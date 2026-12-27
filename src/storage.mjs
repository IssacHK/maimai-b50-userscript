import {
  BOOT_META_KEY,
  CACHE_TTL_MS,
  MAX_AUX_CACHE_BYTES,
  STORAGE_PREFIX,
} from './constants.mjs';

let cacheEpoch = 0;

export function getCacheEpoch() {
  return cacheEpoch;
}

export function bumpCacheEpoch() {
  cacheEpoch += 1;
  return cacheEpoch;
}

export function isCurrentCacheEpoch(epoch) {
  return epoch === cacheEpoch;
}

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

export function lsSet(key, val, guardEpoch = null) {
  if (guardEpoch !== null && guardEpoch !== cacheEpoch) return false;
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
    if (typeof localStorage === 'undefined') return false;
    localStorage.removeItem(STORAGE_PREFIX + key);
    return true;
  } catch {
    return false;
  }
}

export function lsRemoveByPrefix() {
  try {
    if (typeof localStorage === 'undefined') return false;
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
    return true;
  } catch {
    return false;
  }
}

export function loadCachedWithTTL(key) {
  const entry = lsGet(key);
  if (!entry || typeof entry !== 'object') return null;
  if (entry.expireAt && entry.expireAt > Date.now() && entry.data !== undefined && entry.data !== null) {
    return { data: entry.data, fresh: true, expireAt: entry.expireAt };
  }
  if (entry.data !== undefined && entry.data !== null) {
    return { data: entry.data, fresh: false, expireAt: entry.expireAt || 0 };
  }
  return null;
}

export function saveCachedWithTTL(key, data, ttlMs = CACHE_TTL_MS, guardEpoch = null) {
  return lsSet(key, { data, expireAt: Date.now() + ttlMs }, guardEpoch);
}

export function saveCachedWithSizeGuard(
  key,
  data,
  ttlMs = CACHE_TTL_MS,
  maxBytes = MAX_AUX_CACHE_BYTES,
  guardEpoch = null,
  explicitExpireAt = null
) {
  if (guardEpoch !== null && guardEpoch !== cacheEpoch) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    const expireAt = typeof explicitExpireAt === 'number' ? explicitExpireAt : Date.now() + ttlMs;
    const payload = JSON.stringify({ data, expireAt });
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
// 玩家獨立命名空間（避免切換帳號時混合不同玩家嘅成績、遊玩次數與覆蓋設定）
// =========================================================================

export function getScopedStorageKey(baseKey, scopeId) {
  if (!scopeId) return baseKey;
  return `${baseKey}__p_${scopeId}`;
}

export function migrateLegacyUnscopedPlayerData(buildScopeFn, defaultRegion = 'intl') {
  const legacyScores = lsGet('scores', null);
  const legacyPc = lsGet('play_counts_v1', null);
  const legacyOverrides = lsGet('overrides', null);
  const hasLegacyScores = Boolean(legacyScores && Array.isArray(legacyScores.records) && legacyScores.records.length);
  const hasLegacyPc = Boolean(legacyPc && typeof legacyPc === 'object' && legacyPc.data?.byKey);
  const hasLegacyOverrides = typeof legacyOverrides === 'string' && legacyOverrides.trim().length > 0;
  if (!hasLegacyScores && !hasLegacyPc && !hasLegacyOverrides) {
    return { migrated: false, scopeId: null, isUnnamed: false };
  }

  const reg = (legacyScores && legacyScores.region) || defaultRegion || 'intl';
  const legacyName = legacyScores?.profile?.playerName || null;
  const legacyId = legacyScores?.profile?.playerId || null;
  const isUnnamed = !legacyId && !legacyName;
  const scopeId = isUnnamed
    ? `legacy_${reg === 'jp' ? 'jp' : 'intl'}`
    : buildScopeFn(reg, { playerId: legacyId, playerName: legacyName });

  let allOk = true;
  const toRemove = [];
  if (hasLegacyScores) {
    const targetScoresKey = getScopedStorageKey('scores', scopeId);
    if (!lsGet(targetScoresKey, null)) {
      const ok = lsSet(targetScoresKey, legacyScores);
      allOk = ok && allOk;
      if (ok) toRemove.push('scores');
    } else {
      toRemove.push('scores');
    }
  }
  if (hasLegacyPc) {
    const targetPcKey = getScopedStorageKey('play_counts_v1', scopeId);
    if (!lsGet(targetPcKey, null)) {
      const ok = lsSet(targetPcKey, legacyPc);
      allOk = ok && allOk;
      if (ok) toRemove.push('play_counts_v1');
    } else {
      toRemove.push('play_counts_v1');
    }
  }
  if (hasLegacyOverrides) {
    const targetOvKey = getScopedStorageKey('overrides', scopeId);
    if (lsGet(targetOvKey, null) === null) {
      const ok = lsSet(targetOvKey, legacyOverrides);
      allOk = ok && allOk;
      if (ok) toRemove.push('overrides');
    } else {
      toRemove.push('overrides');
    }
  }
  if (allOk) {
    toRemove.forEach((k) => lsRemove(k));
  }
  return { migrated: allOk, scopeId, isUnnamed };
}

// =========================================================================
// 方案 B：極輕量啟動摘要（< 300 Bytes，免開頁反序列化 MB 級成績與曲庫）
// =========================================================================

export function loadBootMeta(defaultRegion) {
  const fast = lsGet(BOOT_META_KEY, null);
  if (fast && typeof fast === 'object') {
    return fast;
  }
  // 首次由 v1.9.0 / v2.0.0 升級時自動一次性遷移摘要，之後開頁零大 JSON 解析
  const prefs = lsGet('prefs', {}) || {};
  const scores = lsGet('scores', null);
  const migrated = {
    total: typeof scores?.summary?.total === 'number' ? scores.summary.total : null,
    showPageConstants: prefs.showPageConstants !== false,
    loadThirdPartyCovers: prefs.loadThirdPartyCovers !== false,
    dbSource: prefs.dbSource || 'auto',
    region: scores?.region || defaultRegion || 'intl',
    gameVer: scores?.gameVer || null,
    activePlayerScope: null,
  };
  lsSet(BOOT_META_KEY, migrated);
  return migrated;
}

export function trySaveBootMeta(patch, guardEpoch = null) {
  if (guardEpoch !== null && guardEpoch !== cacheEpoch) {
    return { ok: false, data: null };
  }
  const cur = lsGet(BOOT_META_KEY, {}) || {};
  const next = { ...cur, ...patch };
  const ok = lsSet(BOOT_META_KEY, next, guardEpoch);
  return { ok, data: next };
}

export function saveBootMeta(patch, guardEpoch = null) {
  return trySaveBootMeta(patch, guardEpoch).data;
}
