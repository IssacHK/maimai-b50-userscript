import {
  BOOT_META_KEY,
  CACHE_TTL_MS,
  MAX_AUX_CACHE_BYTES,
  STORAGE_PREFIX,
} from './constants.mjs';

export function lsGet(key, fallback = null) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function lsSet(key, val) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(val));
    return true;
  } catch (e) {
    console.warn('[B50 Private] localStorage write failed:', e);
    return false;
  }
}

export function lsRemove(key) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(STORAGE_PREFIX + key);
  } catch {}
}

export function lsRemoveByPrefix() {
  try {
    if (typeof localStorage === 'undefined') return;
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {}
}

export function loadCachedWithTTL(key) {
  const entry = lsGet(key);
  if (!entry || typeof entry !== 'object') return null;
  if (entry.expireAt && entry.expireAt > Date.now() && entry.data) {
    return { data: entry.data, fresh: true };
  }
  if (entry.data) {
    return { data: entry.data, fresh: false };
  }
  return null;
}

export function saveCachedWithTTL(key, data, ttlMs = CACHE_TTL_MS) {
  lsSet(key, { data, expireAt: Date.now() + ttlMs });
}

export function saveCachedWithSizeGuard(key, data, ttlMs = CACHE_TTL_MS, maxBytes = MAX_AUX_CACHE_BYTES) {
  try {
    if (typeof localStorage === 'undefined') return false;
    const payload = JSON.stringify({ data, expireAt: Date.now() + ttlMs });
    if (payload.length > maxBytes) {
      console.warn(
        `[B50 Private] skipping localStorage cache for ${key} (${Math.round(payload.length / 1024)} KB > limit)`
      );
      return false;
    }
    localStorage.setItem(STORAGE_PREFIX + key, payload);
    return true;
  } catch (e) {
    console.warn('[B50 Private] localStorage write failed:', e);
    return false;
  }
}

// =========================================================================
// 方案 B：極輕量啟動摘要（< 200 Bytes，免開頁反序列化 MB 級成績與曲庫）
// =========================================================================

export function loadBootMeta(defaultRegion) {
  const fast = lsGet(BOOT_META_KEY, null);
  if (fast && typeof fast === 'object') {
    return fast;
  }
  // 首次由 v1.9.0 升級時自動一次性遷移摘要，之後開頁零大 JSON 解析
  const prefs = lsGet('prefs', {}) || {};
  const scores = lsGet('scores', null);
  const migrated = {
    total: typeof scores?.summary?.total === 'number' ? scores.summary.total : null,
    showPageConstants: prefs.showPageConstants !== false,
    dbSource: prefs.dbSource || 'auto',
    region: scores?.region || defaultRegion || 'intl',
    gameVer: scores?.gameVer || null,
  };
  lsSet(BOOT_META_KEY, migrated);
  return migrated;
}

export function saveBootMeta(patch) {
  const cur = lsGet(BOOT_META_KEY, {}) || {};
  const next = { ...cur, ...patch };
  lsSet(BOOT_META_KEY, next);
  return next;
}
