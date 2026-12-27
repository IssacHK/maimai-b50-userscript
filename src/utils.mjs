import {
  ChartType,
  DIFF_KEYS,
  DIFF_SHORT,
  DXR_COVER_BASE,
  DX_STAR_DEFS,
  FCAP_RANK,
  GameVersion,
  HK_ARCADE_ZH,
  HK_REGION_ZH,
  JACKET_PNG_BASE,
  JACKET_WEBP_BASE,
  PC_CACHE_TTL_MS,
  PC_COLOR_TIERS,
  RANK_DEFS,
  RANK_SSS_PLUS,
  SYNC_RANK,
  VERSION_NAMES,
} from './constants.mjs';

let dynamicVersionNames = [];

export function setDynamicVersionNames(names) {
  if (Array.isArray(names) && names.length) {
    dynamicVersionNames = names;
  }
}

export function getRemovedSongs(region, gameVer) {
  if (region === 'jp') {
    if (gameVer > GameVersion.BUDDiES) {
      return [
        '全世界共通リズム感テスト',
        '君の知らない物語',
        'Our Fighting',
        'おじゃま虫',
        'はじめまして地球人さん',
        'ヒビカセ',
        'アンチクロックワイズ',
      ];
    }
    return ['全世界共通リズム感テスト'];
  }
  if (region === 'intl') {
    const list = [
      'コネクト',
      'シュガーソングとビターステップ',
      'Mr. Wonderland',
      'ワンダーラスト',
      'LOSER',
      'U.S.A.',
      '新宝島',
      'アウトサイダー',
      'ジャガーノート',
    ];
    if (gameVer > GameVersion.BUDDiES) {
      list.push(
        '泥の分際で私だけの大切を奪おうだなんて',
        'テリトリーバトル',
        'くらべられっ子',
        'あの世行きのバスに乗ってさらば。',
        'アンダーキッズ'
      );
    }
    return list;
  }
  return [];
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function scheduleIdle(fn, timeout = 250) {
  if (typeof requestIdleCallback === 'function') {
    return { kind: 'idle', id: requestIdleCallback(fn, { timeout }) };
  }
  return { kind: 'timeout', id: setTimeout(fn, 60) };
}

export function cancelIdle(handle) {
  if (!handle) return;
  if (typeof handle === 'object') {
    if (handle.kind === 'idle' && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(handle.id);
    } else if (handle.kind === 'timeout') {
      clearTimeout(handle.id);
    }
    return;
  }
  clearTimeout(handle);
}

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getText(el) {
  return el ? (el.textContent || '').trim() : '';
}

export function getRegionFromOrigin(origin = typeof location !== 'undefined' ? location.origin : '') {
  return origin === 'https://maimaidx-eng.com' ? 'intl' : 'jp';
}

export function getVersionName(ver) {
  return VERSION_NAMES[ver] || dynamicVersionNames[ver] || `v${ver}`;
}

export function getChartTypeName(ct) {
  if (ct === ChartType.DX) return 'DX';
  if (ct === ChartType.STANDARD) return 'STD';
  return 'UTG';
}

export function normalizeSongName(name) {
  if (name === 'D✪N’T  ST✪P  R✪CKIN’') return 'D✪N’T ST✪P R✪CKIN’';
  return String(name || '')
    .replace(/" \+ '/g, '')
    .replace(/' \+ "/g, '');
}

export function getSongNickname(name, genre) {
  if (name === 'Link') {
    return String(genre || '').includes('niconico') ? 'Link (nico)' : 'Link (org)';
  }
  return name;
}

export function getGenreFromNickname(nickname) {
  if (nickname === 'Link (nico)') return 'niconico';
  if (nickname === 'Link (org)') return 'maimai';
  return '';
}

export function getSongKey(name, genre, chartType, difficulty) {
  return `${getSongNickname(name, genre)} [${getChartTypeName(chartType)}] ${difficulty}`;
}

export function getRecordKey(rec) {
  if (rec && rec._key) return rec._key;
  const k = getSongKey(rec.songName, rec.genre, rec.chartType, rec.difficulty);
  if (rec && typeof rec === 'object') rec._key = k;
  return k;
}

export function getSheetIdForDxRatingNet(name, genre, chartType, difficulty) {
  const ct = chartType === ChartType.DX ? 'dx' : 'std';
  const df = DIFF_KEYS[difficulty] || 'master';
  let title = name;
  if (name === 'Link' && String(genre || '').includes('maimai')) {
    title = 'Link (2)';
  }
  return `${title}__dxrt__${ct}__dxrt__${df}`;
}

export function getArcadeSongLink(title, chartType, difficulty) {
  const params = new URLSearchParams({
    title: String(title || ''),
    type: chartType === ChartType.DX ? 'dx' : 'std',
    difficulty: DIFF_KEYS[difficulty] || 'master',
  });
  return `https://arcade-songs.zetaraku.dev/maimai/?${params.toString()}`;
}

export function getMinConstant(gameVer, officialLv) {
  if (!officialLv) return 1;
  const s = String(officialLv).trim();
  const base = parseInt(s, 10);
  if (Number.isNaN(base)) return 1;
  const plus = gameVer > GameVersion.BUDDiES ? 0.6 : 0.7;
  return s.endsWith('+') ? base + plus : base;
}

export function getRankIndex(achv) {
  return RANK_DEFS.findIndex((r) => achv >= r.minAchv);
}

export function getRankByAchv(achv) {
  const idx = getRankIndex(achv);
  return idx >= 0 ? RANK_DEFS[idx] : RANK_DEFS[RANK_DEFS.length - 1];
}

export function getRating(level, achv) {
  const clamped = Math.min(achv, RANK_SSS_PLUS.minAchv);
  const rank = getRankByAchv(clamped);
  if (!rank) return 0;
  if (rank.maxAchv && rank.maxFactor && Math.floor(clamped * 10000) === Math.floor(rank.maxAchv * 10000)) {
    return level * rank.maxAchv * rank.maxFactor;
  }
  return level * clamped * rank.factor;
}

export function formatTime(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return String(ts);
  }
}

export function pickLocalized(obj) {
  if (!obj || typeof obj !== 'object') return '';
  return obj['zh-Hans'] || obj.ja || obj.en || Object.values(obj).find((v) => typeof v === 'string') || '';
}

export function formatTagDescHtml(rawStr) {
  if (!rawStr) return '';
  return esc(rawStr)
    .replace(/~~([^~]+)~~/g, '<del class="tag-del">$1</del>')
    .replace(/\n+/g, '<br/>');
}

export function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getPlayCountTier(pc) {
  for (const tier of PC_COLOR_TIERS) {
    if (pc >= tier.min) return tier;
  }
  return PC_COLOR_TIERS[PC_COLOR_TIERS.length - 1];
}

export function normalizeArcadeKey(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/[＆&]/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function localizeArcadeVenue(v) {
  if (!v || v.c !== 'HK') {
    return {
      displayName: v?.n || '',
      subEnName: '',
      displayAddr: v?.a || '',
      displayRegion: v?.r || '',
    };
  }
  const zh = HK_ARCADE_ZH[normalizeArcadeKey(v.n)];
  if (zh) {
    const hasZhChars = /[\u4e00-\u9fff]/.test(zh[0]);
    return {
      displayName: zh[0],
      subEnName: hasZhChars && zh[0].toLowerCase() !== String(v.n || '').toLowerCase() ? v.n : '',
      displayAddr: zh[1] || v.a || '',
      displayRegion: zh[2] || HK_REGION_ZH[v.r] || v.r || '',
    };
  }
  return {
    displayName: v.n || '',
    subEnName: '',
    displayAddr: v.a || '',
    displayRegion: HK_REGION_ZH[v.r] || v.r || '',
  };
}

export function indexArcadeVenues(venues) {
  if (!Array.isArray(venues)) return [];
  return venues.map((v) => {
    if (v && v._loc && typeof v._searchHay === 'string') return v;
    const loc = localizeArcadeVenue(v);
    const searchHay = `${loc.displayName} ${loc.displayAddr} ${loc.displayRegion} ${v?.n || ''} ${v?.r || ''} ${v?.a || ''}`.toLowerCase();
    return { ...v, _loc: loc, _searchHay: searchHay };
  });
}

export function getCoverUrls(rec, props) {
  const candidates = [];
  if (rec?.imgUrl && /^https:\/\/|^\/maimai-mobile\//.test(rec.imgUrl)) {
    candidates.push(rec.imgUrl);
  }
  if (props?.ico) {
    const ico = String(props.ico).replace(/\.[a-z0-9]+$/i, '');
    candidates.push(`${JACKET_PNG_BASE}${encodeURIComponent(ico)}.png`);
    candidates.push(`${JACKET_WEBP_BASE}${encodeURIComponent(ico)}.webp`);
  }
  if (props?.dxrImg) {
    candidates.push(`${DXR_COVER_BASE}${encodeURIComponent(props.dxrImg)}.jpg`);
  }
  return {
    primary: candidates[0] || '',
    fallback: candidates[1] || '',
    fallback2: candidates[2] || '',
  };
}

export function getDxStars(ratio) {
  if (typeof ratio !== 'number' || Number.isNaN(ratio)) return 0;
  for (const def of DX_STAR_DEFS) {
    if (ratio >= def.minRatio) return def.stars;
  }
  return 0;
}

export function getOfficialLevelBucket(absLv, gameVer) {
  const val = Math.abs(Number(absLv) || 0);
  if (val <= 0) return null;
  const base = Math.floor(val + 1e-6);
  const frac = val - base;
  const plusThreshold = gameVer > GameVersion.BUDDiES ? 0.6 : 0.7;
  if (base >= 15) return '15';
  return frac >= plusThreshold - 1e-4 ? `${base}+` : `${base}`;
}

export function pickBetterFcap(a, b) {
  const ra = a ? FCAP_RANK[a] || 0 : 0;
  const rb = b ? FCAP_RANK[b] || 0 : 0;
  return rb > ra ? b : a || null;
}

export function pickBetterSync(a, b) {
  const ra = a ? SYNC_RANK[a] || 0 : 0;
  const rb = b ? SYNC_RANK[b] || 0 : 0;
  return rb > ra ? b : a || null;
}

export function pickBetterDxScore(a, b) {
  if (!a || !(a.max > 0)) return b && b.max > 0 ? b : null;
  if (!b || !(b.max > 0)) return a;
  return b.player > a.player ? b : a;
}

// 解析 maimai-NET playlog 時間字串（日本時間 UTC+9）："2026/12/25 16:40"
export function parseMaimaiPlayDate(dateStr) {
  if (!dateStr) return 0;
  const m = String(dateStr).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
  if (!m) return 0;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10) - 1;
  const d = parseInt(m[3], 10);
  const h = parseInt(m[4], 10);
  const mi = parseInt(m[5], 10);
  // 日本標準時間 JST (UTC+9) 轉 UTC epoch ms
  return Date.UTC(y, mo, d, h - 9, mi, 0, 0);
}

export function parseManualOverrides(input) {
  if (!input) return [];
  const results = [];
  for (const rawLine of input.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('##');
    if (parts.length !== 4) continue;
    const name = parts[0].trim();
    const ctStr = parts[1].trim().toLowerCase();
    const diffStr = parts[2].trim().toLowerCase();
    const level = parseFloat(parts[3].trim());
    const diff = DIFF_SHORT.findIndex((d) => d.toLowerCase() === diffStr);
    if (!name || diff < 0 || diff > 4 || !(level > 0)) continue;
    results.push({
      name,
      genre: getGenreFromNickname(name),
      dx: ctStr === 'dx' ? ChartType.DX : ChartType.STANDARD,
      diff,
      level,
    });
  }
  return results;
}

function fnv1aHex(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildPlayerScopeKey(region, identity = {}) {
  const reg = region === 'jp' ? 'jp' : 'intl';
  const rawId = typeof identity?.playerId === 'string' ? identity.playerId.trim() : '';
  if (rawId) {
    return `${reg}_id_${fnv1aHex(rawId)}${fnv1aHex(rawId, 0x9e3779b9)}`;
  }
  const rawName = typeof identity?.playerName === 'string' ? identity.playerName.trim() : '';
  if (!rawName) return null;
  const normalized = typeof rawName.normalize === 'function' ? rawName.normalize('NFC') : rawName;
  return `${reg}_n_${fnv1aHex(normalized)}${fnv1aHex(normalized, 0x9e3779b9)}_${normalized.length}`;
}

export function isThirdPartyCoverUrl(url, sameOrigin = typeof location !== 'undefined' ? location.origin : '') {
  const s = String(url || '').trim();
  if (!s) return false;
  if (s.startsWith('/maimai-mobile/') || s.startsWith('data:') || s.startsWith('blob:')) return false;
  if (sameOrigin && s.startsWith(`${sameOrigin}/maimai-mobile/`)) return false;
  return /^https?:\/\//i.test(s) || s.startsWith('//');
}

export function filterCoverUrls(
  coverUrls,
  allowThirdParty = true,
  sameOrigin = typeof location !== 'undefined' ? location.origin : ''
) {
  const cu = coverUrls && typeof coverUrls === 'object' ? coverUrls : {};
  if (allowThirdParty) return cu;
  const allowed = [cu.primary, cu.fallback, cu.fallback2].filter(
    (u) => Boolean(u) && !isThirdPartyCoverUrl(u, sameOrigin)
  );
  return {
    primary: allowed[0] || '',
    fallback: allowed[1] || '',
    fallback2: allowed[2] || '',
  };
}

export async function copyTextWithFallback(
  text,
  doc = typeof document !== 'undefined' ? document : null,
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  const value = String(text ?? '');
  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(value);
      return { ok: true, method: 'clipboard' };
    } catch {}
  }
  if (!doc || !doc.body || typeof doc.createElement !== 'function') {
    return { ok: false, method: 'none' };
  }
  let ta = null;
  try {
    ta = doc.createElement('textarea');
    ta.value = value;
    ta.readOnly = true;
    if (typeof ta.setAttribute === 'function') {
      ta.setAttribute('readonly', '');
      ta.setAttribute('aria-hidden', 'true');
    }
    if (ta.style) {
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      ta.style.width = '1px';
      ta.style.height = '1px';
      ta.style.opacity = '0';
      ta.style.fontSize = '16px';
      ta.style.pointerEvents = 'none';
    }
    doc.body.appendChild(ta);
    if (typeof ta.focus === 'function') {
      try {
        ta.focus({ preventScroll: true });
      } catch {
        ta.focus();
      }
    }
    if (typeof ta.select === 'function') ta.select();
    if (typeof ta.setSelectionRange === 'function') {
      try {
        ta.setSelectionRange(0, value.length);
      } catch {}
    }
    const ok = typeof doc.execCommand === 'function' ? Boolean(doc.execCommand('copy')) : false;
    return { ok, method: ok ? 'execCommand' : 'none' };
  } catch {
    return { ok: false, method: 'none' };
  } finally {
    if (ta && typeof ta.remove === 'function') {
      try {
        ta.remove();
      } catch {}
    }
  }
}

export function isTimestampFresh(ts, now = Date.now(), ttlMs = PC_CACHE_TTL_MS) {
  return typeof ts === 'number' && ts > 0 && now - ts < ttlMs;
}

export function pruneExpiredPlayCounts(
  playCounts,
  now = Date.now(),
  ttlMs = PC_CACHE_TTL_MS,
  records = null,
  wrapperFresh = true,
  fallbackTs = 0
) {
  if (!playCounts || typeof playCounts !== 'object' || !wrapperFresh) {
    return { byKey: {}, byIdx: {}, keyTs: {}, prunedCount: 1 };
  }
  const srcByKey = playCounts.byKey && typeof playCounts.byKey === 'object' ? playCounts.byKey : {};
  const srcByIdx = playCounts.byIdx && typeof playCounts.byIdx === 'object' ? playCounts.byIdx : {};
  const srcKeyTs = playCounts.keyTs && typeof playCounts.keyTs === 'object' ? playCounts.keyTs : {};
  const byIdx = {};
  const expiredIdxSet = new Set();
  const validIdxSet = new Set();
  let prunedCount = 0;

  for (const [idx, ts] of Object.entries(srcByIdx)) {
    if (isTimestampFresh(ts, now, ttlMs)) {
      byIdx[idx] = ts;
      validIdxSet.add(idx);
    } else {
      expiredIdxSet.add(idx);
      prunedCount++;
    }
  }

  // 若提供 records，建立 key -> idx 對應，方便清除已過期 idx 對應嘅 byKey 舊項目
  const keyToIdx = new Map();
  if (Array.isArray(records)) {
    for (const r of records) {
      if (r && r.idx) {
        keyToIdx.set(getRecordKey(r), r.idx);
      }
    }
  }

  const byKey = {};
  const keyTs = {};
  for (const [k, val] of Object.entries(srcByKey)) {
    if (!Array.isArray(val) || typeof val[0] !== 'number') {
      prunedCount++;
      continue;
    }
    const explicitTs = typeof srcKeyTs[k] === 'number' ? srcKeyTs[k] : 0;
    if (explicitTs > 0) {
      if (isTimestampFresh(explicitTs, now, ttlMs)) {
        byKey[k] = val;
        keyTs[k] = explicitTs;
      } else {
        prunedCount++;
      }
      continue;
    }
    const linkedIdx = keyToIdx.get(k);
    if (linkedIdx) {
      if (expiredIdxSet.has(linkedIdx)) {
        prunedCount++;
        continue;
      }
      if (validIdxSet.has(linkedIdx)) {
        byKey[k] = val;
        keyTs[k] = byIdx[linkedIdx];
        continue;
      }
    }
    // 舊版無 keyTs 快取且包裝尚未過期：沿用 fallbackTs（唔會自動續期）
    if (fallbackTs > 0) {
      if (isTimestampFresh(fallbackTs, now, ttlMs)) {
        byKey[k] = val;
        keyTs[k] = fallbackTs;
      } else {
        prunedCount++;
      }
    } else {
      byKey[k] = val;
    }
  }
  return { byKey, byIdx, keyTs, prunedCount };
}

export function computePlayCountsCacheExpireAt(playCounts, now = Date.now(), ttlMs = PC_CACHE_TTL_MS) {
  let maxTs = 0;
  const check = (map) => {
    if (!map || typeof map !== 'object') return;
    for (const ts of Object.values(map)) {
      if (typeof ts === 'number' && ts > maxTs) maxTs = ts;
    }
  };
  check(playCounts?.byIdx);
  check(playCounts?.keyTs);
  if (maxTs > 0) return maxTs + ttlMs;
  return now + ttlMs;
}
