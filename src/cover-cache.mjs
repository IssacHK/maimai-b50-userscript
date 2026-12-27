import {
  COVER_IDB_MAX_ENTRIES,
  COVER_IDB_NAME,
  COVER_IDB_STORE,
  COVER_IDB_TTL_MS,
} from './constants.mjs';
import { cancelIdle, isThirdPartyCoverUrl, scheduleIdle } from './utils.mjs';

// =========================================================================
// 方案 C：三層封面圖庫（記憶體 ImageBitmap 池 → IndexedDB Blob 持久化 → 智慧 CORS 請求）
// =========================================================================

const memoryCoverMap = new Map();
const inflightCoverMap = new Map();
const failedUrlSet = new Set();
const activeFetchControllers = new Set();
const activeImageCancels = new Set();
let idbPromise = null;
let idbWriteCount = 0;
let coverCacheEpoch = 0;
let prewarmRunning = false;
let prewarmIdleHandle = null;

export function getCoverCacheEpoch() {
  return coverCacheEpoch;
}

export function cancelCoverPrewarm() {
  prewarmRunning = false;
  if (prewarmIdleHandle) {
    cancelIdle(prewarmIdleHandle);
    prewarmIdleHandle = null;
  }
}

function abortActiveCoverRequests() {
  activeFetchControllers.forEach((ctrl) => {
    try {
      ctrl.abort();
    } catch {}
  });
  activeFetchControllers.clear();
  activeImageCancels.forEach((cancelFn) => {
    try {
      cancelFn();
    } catch {}
  });
  activeImageCancels.clear();
}

function getCoverIdFromUrls(urls) {
  return urls[0] || '';
}

function openCoverIdb() {
  if (typeof indexedDB === 'undefined' || !indexedDB) return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(COVER_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(COVER_IDB_STORE)) {
          db.createObjectStore(COVER_IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGetCover(id, epoch = coverCacheEpoch) {
  if (!id || epoch !== coverCacheEpoch) return null;
  const db = await openCoverIdb();
  if (!db || epoch !== coverCacheEpoch) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_IDB_STORE, 'readonly');
      const req = tx.objectStore(COVER_IDB_STORE).get(id);
      req.onsuccess = () => {
        if (epoch !== coverCacheEpoch) {
          resolve(null);
          return;
        }
        const row = req.result;
        if (row && row.blob && Date.now() - (row.savedAt || 0) < COVER_IDB_TTL_MS) {
          resolve(row);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneCoverIdbIfNeeded(db, epoch = coverCacheEpoch) {
  if (!db || epoch !== coverCacheEpoch) return;
  return new Promise((resolve) => {
    try {
      if (epoch !== coverCacheEpoch) {
        resolve();
        return;
      }
      const tx = db.transaction(COVER_IDB_STORE, 'readwrite');
      const store = tx.objectStore(COVER_IDB_STORE);
      const countReq = store.count();
      countReq.onsuccess = () => {
        if (epoch !== coverCacheEpoch) {
          try { tx.abort(); } catch {}
          resolve();
          return;
        }
        const total = countReq.result || 0;
        if (total <= COVER_IDB_MAX_ENTRIES) {
          resolve();
          return;
        }
        const allReq = store.getAll();
        allReq.onsuccess = () => {
          if (epoch !== coverCacheEpoch) {
            try { tx.abort(); } catch {}
            resolve();
            return;
          }
          const rows = Array.isArray(allReq.result) ? allReq.result : [];
          rows.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
          const removeCount = Math.max(0, rows.length - Math.floor(COVER_IDB_MAX_ENTRIES * 0.85));
          for (let i = 0; i < removeCount; i++) {
            if (rows[i]?.id) store.delete(rows[i].id);
          }
          resolve();
        };
        allReq.onerror = () => resolve();
      };
      countReq.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbPutCover(id, blob, workingUrl, epoch = coverCacheEpoch) {
  if (!id || !blob || epoch !== coverCacheEpoch) return false;
  const db = await openCoverIdb();
  if (!db || epoch !== coverCacheEpoch) return false;
  const wrote = await new Promise((resolve) => {
    try {
      if (epoch !== coverCacheEpoch) {
        resolve(false);
        return;
      }
      const tx = db.transaction(COVER_IDB_STORE, 'readwrite');
      tx.objectStore(COVER_IDB_STORE).put({
        id,
        blob,
        url: workingUrl || id,
        savedAt: Date.now(),
      });
      tx.oncomplete = () => resolve(epoch === coverCacheEpoch);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (!wrote || epoch !== coverCacheEpoch) return false;
  idbWriteCount++;
  if (idbWriteCount % 40 === 0 && epoch === coverCacheEpoch) {
    scheduleIdle(() => {
      if (epoch === coverCacheEpoch) pruneCoverIdbIfNeeded(db, epoch);
    }, 1000);
  }
  return true;
}

async function decodeBlobToDrawable(blob) {
  if (!blob) return null;
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      if (bmp && bmp.width > 0 && bmp.height > 0) return bmp;
    } catch {}
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return null;
  }
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(null);
    };
    img.src = objUrl;
  });
}

async function fetchCoverBlobWithTimeout(url, timeoutMs = 4500, epoch = coverCacheEpoch) {
  if (typeof fetch !== 'function' || epoch !== coverCacheEpoch) return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  if (ctrl) activeFetchControllers.add(ctrl);
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (epoch !== coverCacheEpoch || !res.ok) return null;
    const blob = await res.blob();
    if (epoch !== coverCacheEpoch || !blob || blob.size < 64) return null;
    return blob;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (ctrl) activeFetchControllers.delete(ctrl);
  }
}

export function loadCorsImageFallback(urls, timeoutMs = 5000, epoch = coverCacheEpoch) {
  const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
  if (!list.length || typeof Image === 'undefined' || epoch !== coverCacheEpoch) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let idx = 0;
    let settled = false;
    let timer = null;
    let currentImg = null;
    const cancel = () => {
      if (currentImg) {
        currentImg.onload = null;
        currentImg.onerror = null;
        try {
          currentImg.src = '';
        } catch {}
      }
      done(null);
    };
    const done = (res) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      activeImageCancels.delete(cancel);
      resolve(res);
    };
    activeImageCancels.add(cancel);
    const tryNext = () => {
      if (settled || epoch !== coverCacheEpoch) return done(null);
      if (idx >= list.length) return done(null);
      const url = list[idx++];
      if (timer) clearTimeout(timer);
      let img;
      try {
        img = new Image();
      } catch {
        return done(null);
      }
      currentImg = img;
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      timer = setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        if (epoch === coverCacheEpoch) failedUrlSet.add(url);
        tryNext();
      }, timeoutMs);
      img.onload = () => {
        if (epoch !== coverCacheEpoch) return done(null);
        if (img.naturalWidth > 0 && img.naturalHeight > 0) done(img);
        else tryNext();
      };
      img.onerror = () => {
        if (epoch === coverCacheEpoch) failedUrlSet.add(url);
        tryNext();
      };
      img.src = url;
    };
    tryNext();
  });
}

export async function loadCoverFast(urls, options = {}) {
  const allowThirdParty = options.allowThirdParty !== false;
  const sameOrigin = options.sameOrigin;
  const rawList = (Array.isArray(urls) ? urls : [urls])
    .filter(Boolean)
    .filter((u) => allowThirdParty || !isThirdPartyCoverUrl(u, sameOrigin));
  if (!rawList.length) return null;
  const epoch = coverCacheEpoch;
  const coverId = getCoverIdFromUrls(rawList);

  // 第 1 層：記憶體已解碼 ImageBitmap / Image（0ms 命中，轉主題/重畫海報即時完成）
  if (memoryCoverMap.has(coverId)) {
    return memoryCoverMap.get(coverId);
  }
  const inflightKey = `${epoch}|${allowThirdParty ? 'all' : 'fp'}|${coverId}`;
  if (inflightCoverMap.has(inflightKey)) {
    return inflightCoverMap.get(inflightKey);
  }

  const task = (async () => {
    // 第 2 層：IndexedDB 持久化 Blob 圖庫（跨重新整理/重開瀏覽器 0 網絡請求）
    const cachedRow = await idbGetCover(coverId, epoch);
    if (epoch !== coverCacheEpoch) return null;
    if (cachedRow && cachedRow.blob) {
      const decoded = await decodeBlobToDrawable(cachedRow.blob);
      if (epoch !== coverCacheEpoch) {
        if (decoded && typeof decoded.close === 'function') {
          try { decoded.close(); } catch {}
        }
        return null;
      }
      if (decoded) {
        memoryCoverMap.set(coverId, decoded);
        return decoded;
      }
    }

    // 第 3 層：優先嘗試本 session 未失敗過嘅封面鏡像源，拿到 Blob 寫入 IndexedDB
    const orderedUrls = rawList
      .filter((u) => !failedUrlSet.has(u))
      .concat(rawList.filter((u) => failedUrlSet.has(u)));

    for (const url of orderedUrls) {
      if (epoch !== coverCacheEpoch) return null;
      // 同源 /maimai-mobile/ 圖片唔走 credentials:'omit' CORS fetch，交由後面 Image 處理
      if (url.startsWith('/')) continue;
      const blob = await fetchCoverBlobWithTimeout(url, 4500, epoch);
      if (epoch !== coverCacheEpoch) return null;
      if (blob) {
        const decoded = await decodeBlobToDrawable(blob);
        if (epoch !== coverCacheEpoch) {
          if (decoded && typeof decoded.close === 'function') {
            try { decoded.close(); } catch {}
          }
          return null;
        }
        if (decoded) {
          memoryCoverMap.set(coverId, decoded);
          idbPutCover(coverId, blob, url, epoch);
          return decoded;
        }
      }
      if (epoch === coverCacheEpoch) failedUrlSet.add(url);
    }

    if (epoch !== coverCacheEpoch) return null;
    // 後備：傳統 <img crossOrigin="anonymous">
    const fallbackImg = await loadCorsImageFallback(orderedUrls, 5000, epoch);
    if (epoch !== coverCacheEpoch) return null;
    if (fallbackImg) {
      memoryCoverMap.set(coverId, fallbackImg);
    }
    return fallbackImg;
  })();

  inflightCoverMap.set(inflightKey, task);
  try {
    return await task;
  } finally {
    if (inflightCoverMap.get(inflightKey) === task) {
      inflightCoverMap.delete(inflightKey);
    }
  }
}

export async function loadImagesPool(entries, concurrency = 12, onProgress = null, options = {}) {
  const allowThirdParty = options.allowThirdParty !== false;
  const sameOrigin = options.sameOrigin;
  const result = new Map();
  const unique = [];
  const seenKeys = new Set();
  for (const e of entries || []) {
    if (!e || !e.key || seenKeys.has(e.key)) continue;
    seenKeys.add(e.key);
    const urls = [e.coverUrls?.primary, e.coverUrls?.fallback, e.coverUrls?.fallback2]
      .filter(Boolean)
      .filter((u) => allowThirdParty || !isThirdPartyCoverUrl(u, sameOrigin));
    if (!urls.length) {
      result.set(e.key, null);
      continue;
    }
    unique.push({ key: e.key, urls });
  }
  const total = unique.length;
  let doneCount = 0;
  if (onProgress) onProgress(0, total);
  if (!unique.length) return result;
  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      const cur = unique[cursor++];
      const img = await loadCoverFast(cur.urls, { allowThirdParty, sameOrigin });
      result.set(cur.key, img);
      doneCount++;
      if (onProgress) onProgress(doneCount, total);
    }
  };
  const workers = [];
  const count = Math.min(Math.max(1, concurrency), unique.length || 1);
  for (let i = 0; i < count; i++) workers.push(worker());
  await Promise.all(workers);
  return result;
}

// 當玩家打開 B50 總覽時，背景低優先序靜默預熱 B50 封面到 IndexedDB，撳「匯出 PNG」時秒出
export function prewarmB50CoversIdle(ratingData, options = {}) {
  const allowThirdParty = options.allowThirdParty !== false;
  const sameOrigin = options.sameOrigin;
  if (!allowThirdParty) {
    cancelCoverPrewarm();
    return;
  }
  if (prewarmRunning || !ratingData || !ratingData.newRecords) return;
  const b50 = ratingData.newRecords
    .slice(0, ratingData.newTopCount)
    .concat(ratingData.oldRecords.slice(0, ratingData.oldTopCount));
  const pendingUrls = [];
  for (const r of b50) {
    const urls = [r.coverUrls?.primary, r.coverUrls?.fallback, r.coverUrls?.fallback2].filter(Boolean);
    if (urls.length && !memoryCoverMap.has(urls[0])) {
      pendingUrls.push(urls);
    }
  }
  if (!pendingUrls.length) return;
  const epoch = coverCacheEpoch;
  prewarmRunning = true;
  let idx = 0;
  const step = () => {
    prewarmIdleHandle = null;
    if (!prewarmRunning || epoch !== coverCacheEpoch) {
      prewarmRunning = false;
      return;
    }
    if (idx >= pendingUrls.length) {
      prewarmRunning = false;
      return;
    }
    const batch = pendingUrls.slice(idx, idx + 2);
    idx += 2;
    Promise.all(batch.map((u) => loadCoverFast(u, { allowThirdParty, sameOrigin })))
      .catch(() => {})
      .finally(() => {
        if (!prewarmRunning || epoch !== coverCacheEpoch) {
          prewarmRunning = false;
          return;
        }
        prewarmIdleHandle = scheduleIdle(step, 800);
      });
  };
  prewarmIdleHandle = scheduleIdle(step, 800);
}

export async function clearCoverCache() {
  // 必須喺任何 await 之前同步遞增 epoch、取消預熱與中斷進行中請求，杜絕清快取後背景回寫
  coverCacheEpoch += 1;
  cancelCoverPrewarm();
  abortActiveCoverRequests();
  inflightCoverMap.clear();
  idbWriteCount = 0;

  memoryCoverMap.forEach((val) => {
    if (val && typeof val.close === 'function') {
      try {
        val.close();
      } catch {}
    }
  });
  memoryCoverMap.clear();
  failedUrlSet.clear();
  const db = await openCoverIdb();
  if (!db) return true;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_IDB_STORE, 'readwrite');
      tx.objectStore(COVER_IDB_STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
