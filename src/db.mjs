import {
  BUNDLE_ARCADES_URL,
  BUNDLE_DXR_META_URL,
  BUNDLE_SONGS_INTL_URL,
  BUNDLE_SONGS_JP_URL,
  CACHE_TTL_MS,
  ChartType,
  DXRATING_API_URL,
  DXRATING_ARCADES_URL,
  DXRATING_GITHUB_URL,
  Difficulty,
  LATEST_DB_VERSION,
  MAGIC_URLS,
  MAI_TOOLS_BASE_URL,
  OTOGE_DB_URLS,
  SOURCE_LABELS,
} from './constants.mjs';
import {
  getCacheEpoch,
  isCurrentCacheEpoch,
  loadCachedWithTTL,
  saveCachedWithSizeGuard,
  saveCachedWithTTL,
} from './storage.mjs';
import {
  getGenreFromNickname,
  getMinConstant,
  getRemovedSongs,
  getSongKey,
  getSongNickname,
  indexArcadeVenues,
  normalizeSongName,
  parseManualOverrides,
  pickLocalized,
  setDynamicVersionNames,
} from './utils.mjs';

let nextDbRev = 1;
const EMPTY_SET = new Set();

export class SongDatabase {
  constructor(gameVer, region) {
    this.gameVer = gameVer;
    this.region = region;
    this.dxMap = new Map();
    this.standardMap = new Map();
    this.rev = nextDbRev++;
  }

  insertOrUpdateSong(song) {
    if (!song || !song.name) return;
    if (this.updateSong(song)) return;
    const map = song.dx === ChartType.DX ? this.dxMap : this.standardMap;
    const key = getSongNickname(song.name, song.genre);
    if (map.has(key)) return;

    const copy = {
      ...song,
      lv: Array.isArray(song.lv) ? song.lv.slice() : [],
    };
    const regOverride = copy.regionOverrides && copy.regionOverrides[this.region];
    if (regOverride) {
      if (typeof regOverride.debut === 'number' && regOverride.debut >= 0) {
        copy.debut = regOverride.debut;
      }
      if (Array.isArray(regOverride.lv)) {
        copy.lv = copy.lv.map((oldLv, idx) =>
          regOverride.lv[idx] > 0 ? regOverride.lv[idx] : oldLv
        );
      }
    }
    map.set(key, copy);
    this.rev = nextDbRev++;
  }

  updateSong(update) {
    if (!update || !update.name) return false;
    const map = update.dx === ChartType.DX ? this.dxMap : this.standardMap;
    const key = map.has(update.name)
      ? update.name
      : getSongNickname(update.name, update.genre);
    const existing = map.get(key);
    if (!existing) return false;

    let levels = existing.lv;
    if (Array.isArray(update.lv)) {
      const len = Math.max(existing.lv.length, update.lv.length);
      levels = Array.from({ length: len }, (_, i) => {
        const nv = update.lv[i];
        return typeof nv === 'number' && !Number.isNaN(nv) && nv !== 0 ? nv : existing.lv[i] || 0;
      });
    }
    map.set(key, {
      ...existing,
      ...update,
      lv: levels,
    });
    this.rev = nextDbRev++;
    return true;
  }

  deleteSong(name) {
    this.dxMap.delete(name);
    this.standardMap.delete(name);
    this.rev = nextDbRev++;
  }

  getSongProperties(songName, genre, chartType) {
    if (!songName) return null;
    const map = chartType === ChartType.DX ? this.dxMap : this.standardMap;
    return map.get(songName) || map.get(getSongNickname(songName, genre)) || null;
  }
}

// =========================================================================
// 方案 B：零深拷貝 Overlay 覆蓋層（無手動覆蓋時 O(1) 零配置；有覆蓋時只建 K 筆差異）
// =========================================================================

function createOverlayMapView(baseMap, shadowMap) {
  if (!shadowMap.size) return baseMap;
  return {
    get(k) {
      return shadowMap.has(k) ? shadowMap.get(k) : baseMap.get(k);
    },
    has(k) {
      return shadowMap.has(k) || baseMap.has(k);
    },
    forEach(cb) {
      baseMap.forEach((v, k) => {
        cb(shadowMap.has(k) ? shadowMap.get(k) : v, k);
      });
      shadowMap.forEach((v, k) => {
        if (!baseMap.has(k)) cb(v, k);
      });
    },
  };
}

export function createDbOverlay(baseDb, overridesText) {
  const overrides = parseManualOverrides(overridesText);
  if (!overrides.length || !baseDb) {
    return { db: baseDb, overrideKeys: EMPTY_SET };
  }

  const dxShadow = new Map();
  const stdShadow = new Map();
  const overrideKeys = new Set();

  for (const ov of overrides) {
    const isDx = ov.dx === ChartType.DX;
    const baseMap = isDx ? baseDb.dxMap : baseDb.standardMap;
    const shadow = isDx ? dxShadow : stdShadow;
    const key = baseMap.has(ov.name) || shadow.has(ov.name)
      ? ov.name
      : getSongNickname(ov.name, ov.genre);
    const cur = shadow.get(key) || baseMap.get(key);
    if (cur) {
      const lv = cur.lv.slice();
      while (lv.length <= ov.diff) lv.push(0);
      lv[ov.diff] = ov.level;
      shadow.set(key, { ...cur, lv });
    } else {
      const lv = [0, 0, 0, 0, 0];
      lv[ov.diff] = ov.level;
      shadow.set(key, {
        name: ov.name,
        genre: ov.genre,
        dx: ov.dx,
        debut: baseDb.gameVer,
        lv,
      });
    }
    overrideKeys.add(getSongKey(ov.name, ov.genre, ov.dx, ov.diff));
  }

  const dxView = createOverlayMapView(baseDb.dxMap, dxShadow);
  const stdView = createOverlayMapView(baseDb.standardMap, stdShadow);

  const overlayDb = {
    gameVer: baseDb.gameVer,
    region: baseDb.region,
    rev: `${baseDb.rev}:${overridesText}`,
    dxMap: dxView,
    standardMap: stdView,
    getSongProperties(songName, genre, chartType) {
      if (!songName) return null;
      const view = chartType === ChartType.DX ? dxView : stdView;
      return view.get(songName) || view.get(getSongNickname(songName, genre)) || null;
    },
  };

  return { db: overlayDb, overrideKeys };
}

// =========================================================================
// 上游資料正規化與預編譯資料包融合（前端與 GitHub Actions 共用同一套邏輯）
// =========================================================================

export async function fetchJsonSafe(url, returnMeta = false) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (returnMeta) {
    return {
      data,
      lastModified: res.headers.get('Last-Modified') || null,
    };
  }
  return data;
}

export function mapOtogeVersion(verStr) {
  const prefix = parseInt(String(verStr || '').slice(0, 3), 10);
  if (Number.isNaN(prefix)) return -1;
  const legacy = {
    100: 0,
    110: 1,
    120: 2,
    130: 3,
    140: 4,
    150: 5,
    160: 6,
    170: 7,
    180: 8,
    185: 9,
    190: 10,
    195: 11,
    199: 12,
  };
  if (Object.prototype.hasOwnProperty.call(legacy, prefix)) return legacy[prefix];
  if (prefix >= 200) return 13 + Math.floor((prefix - 200) / 5);
  return -1;
}

export function normalizeFromDxRating(raw, region) {
  const versions = Array.isArray(raw?.versions) ? raw.versions : [];
  const verNames = versions.map((v) => v.version);
  const verToIdx = new Map();
  verNames.forEach((name, idx) => {
    if (name) verToIdx.set(name, idx);
  });
  const diffToIdx = {
    basic: Difficulty.BASIC,
    advanced: Difficulty.ADVANCED,
    expert: Difficulty.EXPERT,
    master: Difficulty.MASTER,
    remaster: Difficulty.ReMASTER,
  };
  const grouped = new Map();

  for (const song of raw?.songs || []) {
    const name = normalizeSongName(song.title);
    const genre = song.category || '';
    const songVerIdx = verToIdx.has(song.version) ? verToIdx.get(song.version) : -1;

    for (const sh of song.sheets || []) {
      if (sh.type !== 'dx' && sh.type !== 'std') continue;
      const diffIdx = diffToIdx[sh.difficulty];
      if (diffIdx === undefined) continue;
      const dx = sh.type === 'dx' ? ChartType.DX : ChartType.STANDARD;
      const groupKey = `${getSongNickname(name, genre)}__${dx}`;

      let entry = grouped.get(groupKey);
      if (!entry) {
        entry = {
          debut: -1,
          genre,
          name,
          dx,
          lv: [0, 0, 0, 0, 0],
          dxrImg: song.imageName || null,
          _baseDebut: -1,
          _allRemoved: true,
        };
        grouped.set(groupKey, entry);
      }

      const regOv = sh.serverOverrides?.[region] || sh.regionOverrides?.[region] || null;
      const intLv =
        typeof regOv?.internalLevelValue === 'number' && regOv.internalLevelValue > 0
          ? regOv.internalLevelValue
          : typeof sh.internalLevelValue === 'number' && sh.internalLevelValue > 0
            ? sh.internalLevelValue
            : 0;
      if (intLv > 0) {
        entry.lv[diffIdx] = intLv;
      } else if (sh.level) {
        entry.lv[diffIdx] = -getMinConstant(LATEST_DB_VERSION, regOv?.level || sh.level);
      }

      const verName = regOv?.version || sh.version || song.version;
      const verIdx = verToIdx.has(verName) ? verToIdx.get(verName) : songVerIdx;
      if (verIdx >= 0) {
        if (entry.debut < 0) entry.debut = verIdx;
        if (diffIdx !== Difficulty.ReMASTER && entry._baseDebut < 0) {
          entry._baseDebut = verIdx;
        }
      }
      if (!(Array.isArray(sh.serverIds) && sh.serverIds.length === 0)) {
        entry._allRemoved = false;
      }
    }
  }

  const songs = [];
  for (const entry of grouped.values()) {
    const debut = entry._baseDebut >= 0 ? entry._baseDebut : entry.debut;
    if (debut < 0 || entry._allRemoved) continue;
    const lv = entry.lv[4] === 0 ? entry.lv.slice(0, 4) : entry.lv;
    const out = { debut, genre: entry.genre, name: entry.name, dx: entry.dx, lv };
    if (entry.dxrImg) out.dxrImg = entry.dxrImg;
    songs.push(out);
  }
  return {
    songs,
    versionNames: verNames,
    sourceUpdatedAt: raw?.updatedAt || raw?.updateTime || null,
  };
}

export function decorateDxrMetaWithSearchIndex(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  if (!meta.aliasSearchBySong && meta.aliasesBySong) {
    const idx = Object.create(null);
    for (const [songName, list] of Object.entries(meta.aliasesBySong)) {
      if (Array.isArray(list) && list.length) {
        idx[songName] = list.map((a) => String(a).toLowerCase()).join('\n');
      }
    }
    meta.aliasSearchBySong = idx;
  }
  return meta;
}

export function extractDxrMeta(raw) {
  const tagGroups = {};
  for (const g of raw?.tagGroups || []) {
    if (g?.id === undefined) continue;
    tagGroups[g.id] = {
      name: pickLocalized(g.localized_name) || `Group ${g.id}`,
      color: typeof g.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(g.color) ? g.color : '#7dd3fc',
    };
  }

  const tags = {};
  for (const t of raw?.tags || []) {
    if (t?.id === undefined) continue;
    tags[t.id] = {
      name: pickLocalized(t.localized_name) || `Tag ${t.id}`,
      desc: pickLocalized(t.localized_description) || '',
      groupId: t.group_id,
    };
  }

  const songsById = new Map();
  for (const s of raw?.songs || []) {
    if (s?.id) songsById.set(s.id, s);
  }

  const diffToIdx = {
    basic: Difficulty.BASIC,
    advanced: Difficulty.ADVANCED,
    expert: Difficulty.EXPERT,
    master: Difficulty.MASTER,
    remaster: Difficulty.ReMASTER,
  };

  const tagByKey = Object.create(null);
  for (const ts of raw?.tagSongs || []) {
    const song = songsById.get(ts?.song_id);
    if (!song) continue;
    if (ts.sheet_type !== 'dx' && ts.sheet_type !== 'std') continue;
    const diffIdx = diffToIdx[ts.sheet_difficulty];
    if (diffIdx === undefined || ts.tag_id === undefined) continue;
    const dx = ts.sheet_type === 'dx' ? ChartType.DX : ChartType.STANDARD;
    const k = getSongKey(normalizeSongName(song.title), song.category || '', dx, diffIdx);
    if (!tagByKey[k]) tagByKey[k] = [];
    if (!tagByKey[k].includes(ts.tag_id)) tagByKey[k].push(ts.tag_id);
  }

  const sheetMeta = Object.create(null);
  for (const song of raw?.songs || []) {
    const name = normalizeSongName(song.title);
    const genre = song.category || '';
    const bpm = typeof song.bpm === 'number' && song.bpm > 0 ? song.bpm : 0;
    for (const sh of song.sheets || []) {
      if (sh.type !== 'dx' && sh.type !== 'std') continue;
      const diffIdx = diffToIdx[sh.difficulty];
      if (diffIdx === undefined) continue;
      const dx = sh.type === 'dx' ? ChartType.DX : ChartType.STANDARD;
      const k = getSongKey(name, genre, dx, diffIdx);
      const nc = sh.noteCounts || {};
      const total = nc.total || 0;
      const tap = nc.tap || 0;
      const hold = nc.hold || 0;
      const slide = nc.slide || 0;
      const touch = nc.touch || 0;
      const brk = nc.break || 0;
      const designer = sh.noteDesigner || '';
      const releaseDate = sh.releaseDate || '';
      const tagIds = tagByKey[k] || null;
      if (!total && !designer && !bpm && !releaseDate && !tagIds) continue;
      sheetMeta[k] = tagIds
        ? [total, tap, hold, slide, touch, brk, designer, bpm, releaseDate, tagIds]
        : [total, tap, hold, slide, touch, brk, designer, bpm, releaseDate];
    }
  }

  const aliasesBySong = Object.create(null);
  for (const al of raw?.aliases || []) {
    const song = songsById.get(al?.song_id);
    if (!song || !al?.name) continue;
    const name = normalizeSongName(song.title);
    const alias = String(al.name).trim();
    if (!name || !alias) continue;
    if (!aliasesBySong[name]) aliasesBySong[name] = [];
    if (!aliasesBySong[name].includes(alias)) aliasesBySong[name].push(alias);
  }

  return decorateDxrMetaWithSearchIndex({
    tagGroups,
    tags,
    sheetMeta,
    aliasesBySong,
    updatedAt: raw?.updatedAt || raw?.updateTime || null,
    fetchedAt: Date.now(),
  });
}

export function extractArcades(raw) {
  const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const venues = [];
  for (const v of items) {
    if (!v || !v.name) continue;
    const insts = (v.installations || []).filter((i) => i && i.gameId === 'maimai');
    if (!insts.length) continue;
    const machineSum = insts.reduce((acc, i) => acc + (Number(i.machineCount) || 0), 0);
    const latestObs = insts.reduce((acc, i) => {
      const d = String(i.observedAt || '').slice(0, 10);
      return d > acc ? d : acc;
    }, '');
    const regSet = Array.from(new Set(insts.map((i) => i.region).filter(Boolean)));
    const la = typeof v.latitude === 'number' ? Math.round(v.latitude * 1e5) / 1e5 : null;
    const lo = typeof v.longitude === 'number' ? Math.round(v.longitude * 1e5) / 1e5 : null;
    venues.push({
      n: String(v.name),
      c: String(v.countryCode || 'OTHER').toUpperCase(),
      r: String(v.region || ''),
      a: String(v.address || ''),
      la,
      lo,
      m: machineSum > 0 ? machineSum : null,
      t: latestObs,
      rg: regSet.join('/'),
    });
  }
  return { venues, fetchedAt: Date.now() };
}

export function normalizeFromOtogeDb(raw, gameVer) {
  const stdKeys = ['lev_bas', 'lev_adv', 'lev_exp', 'lev_mas', 'lev_remas'];
  const dxKeys = ['dx_lev_bas', 'dx_lev_adv', 'dx_lev_exp', 'dx_lev_mas', 'dx_lev_remas'];
  const songs = [];

  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || !item.title || item.catcode === '宴会場') continue;
    const debut = mapOtogeVersion(item.version);
    if (debut < 0) continue;
    const name = normalizeSongName(item.title);
    const genre = item.catcode || '';
    const ico = item.image_url ? String(item.image_url).replace(/\.[a-z0-9]+$/i, '') : null;

    [
      [ChartType.STANDARD, stdKeys],
      [ChartType.DX, dxKeys],
    ].forEach(([dx, keys]) => {
      const hasAny = keys.some((k) => Boolean(item[k]));
      if (!hasAny) return;
      const lv = keys.map((k) => {
        const official = item[k];
        if (!official) return 0;
        const internal = parseFloat(item[k + '_i']);
        if (!Number.isNaN(internal) && internal > 0) return internal;
        return -getMinConstant(gameVer, official);
      });
      const trimmedLv = lv[4] === 0 ? lv.slice(0, 4) : lv;
      const out = { debut, genre, name, dx, lv: trimmedLv };
      if (ico) out.ico = ico;
      songs.push(out);
    });
  }
  return { songs, versionNames: [], sourceUpdatedAt: null };
}

// 方案 D：預編譯資料包建置融合函式（合併 magic 精確定數 + regionInfo + otoge 封面 ico + dxrating 封面與新曲補漏）
export function buildMergedSongBundle({
  magicSongs,
  magicLastModified,
  regionInfoIntl,
  regionInfoJp,
  dxrRaw,
  otogeIntlRaw,
  otogeJpRaw,
}) {
  const dxrIntl = normalizeFromDxRating(dxrRaw, 'intl');
  const dxrJp = normalizeFromDxRating(dxrRaw, 'jp');
  const otogeIntl = normalizeFromOtogeDb(otogeIntlRaw, LATEST_DB_VERSION);
  const otogeJp = normalizeFromOtogeDb(otogeJpRaw, LATEST_DB_VERSION);

  const buildRegionSongs = (region, regionInfo, dxrNorm, otogeNorm) => {
    const db = new SongDatabase(LATEST_DB_VERSION, region);
    for (const s of magicSongs || []) {
      const copy = { ...s };
      if (!copy.genre) copy.genre = getGenreFromNickname(copy.nickname || copy.name);
      db.insertOrUpdateSong(copy);
    }
    if (regionInfo) {
      ['standard', 'dx'].forEach((ctName, idx) => {
        const songsByVer = regionInfo[ctName];
        if (!songsByVer) return;
        const icosByVer = regionInfo[ctName + 'Ico'] || {};
        for (const vStr of Object.keys(songsByVer)) {
          const vInt = parseInt(vStr, 10);
          const list = songsByVer[vStr] || [];
          const icos = icosByVer[vStr] || [];
          list.forEach((name, i) => {
            const patch = { name, dx: idx, debut: vInt };
            if (icos[i]) patch.ico = icos[i];
            db.updateSong(patch);
          });
        }
      });
    }
    // 補齊 otoge-db ico 封面同缺失曲目
    for (const os of otogeNorm.songs) {
      const existing = db.getSongProperties(os.name, os.genre, os.dx);
      if (existing) {
        if (!existing.ico && os.ico) existing.ico = os.ico;
        // 若 magic 某難度只係負數估算，而 otoge 有正數精確定數，用精確定數補上
        if (Array.isArray(os.lv)) {
          for (let i = 0; i < os.lv.length; i++) {
            if (os.lv[i] > 0 && !(existing.lv[i] > 0)) {
              existing.lv[i] = os.lv[i];
            }
          }
        }
      } else {
        db.insertOrUpdateSong(os);
      }
    }
    // 補齊 DXRating dxrImg 封面同超新曲定數
    for (const ds of dxrNorm.songs) {
      const existing = db.getSongProperties(ds.name, ds.genre, ds.dx);
      if (existing) {
        if (!existing.dxrImg && ds.dxrImg) existing.dxrImg = ds.dxrImg;
        if (!existing.genre && ds.genre) existing.genre = ds.genre;
        if (Array.isArray(ds.lv)) {
          for (let i = 0; i < ds.lv.length; i++) {
            if (ds.lv[i] > 0 && !(existing.lv[i] > 0)) {
              existing.lv[i] = ds.lv[i];
            }
          }
        }
      } else {
        db.insertOrUpdateSong(ds);
      }
    }

    const out = [];
    const collect = (map) => {
      map.forEach((s) => {
        const lv = s.lv[4] === 0 ? s.lv.slice(0, 4) : s.lv.slice(0, 5);
        const rec = { debut: s.debut, name: s.name, dx: s.dx, lv };
        if (s.genre) rec.genre = s.genre;
        if (s.ico) rec.ico = s.ico;
        if (s.dxrImg) rec.dxrImg = s.dxrImg;
        out.push(rec);
      });
    };
    collect(db.standardMap);
    collect(db.dxMap);
    return out;
  };

  return {
    schemaVersion: 1,
    generatedAt: Date.now(),
    sourceUpdatedAt: dxrIntl.sourceUpdatedAt || magicLastModified || null,
    versionNames: dxrIntl.versionNames,
    regions: {
      intl: buildRegionSongs('intl', regionInfoIntl, dxrIntl, otogeIntl),
      jp: buildRegionSongs('jp', regionInfoJp, dxrJp, otogeJp),
    },
  };
}

// =========================================================================
// 四層定數載入管線：預編譯高速包 → magic.json → DXRating v1 → otoge-db
// =========================================================================

async function fetchBundleSource(gameVer, region, forceRefresh, onStatus, canPersist) {
  // 歷史舊版本計分（v18..v26）維持使用 magic 對應歷史版本表以保證定數時代一致
  if (gameVer < LATEST_DB_VERSION && MAGIC_URLS[gameVer]) {
    throw new Error(`歷史版本 v${gameVer} 改用專屬版本定數表`);
  }
  const reg = region === 'jp' ? 'jp' : 'intl';
  const cacheKey = `src_bundle_${reg}_v1`;
  const cached = loadCachedWithTTL(cacheKey);
  if (!forceRefresh && cached && cached.fresh && Array.isArray(cached.data?.songs)) {
    return { ...cached.data, fromCache: true };
  }

  onStatus?.(`正在載入預編譯高速曲庫 (${reg.toUpperCase()})...`);
  const url = reg === 'jp' ? BUNDLE_SONGS_JP_URL : BUNDLE_SONGS_INTL_URL;
  const raw = await fetchJsonSafe(url);
  const songs = Array.isArray(raw?.songs) ? raw.songs : raw?.regions?.[reg];
  if (!Array.isArray(songs) || !songs.length) {
    throw new Error('預編譯曲庫格式無效或為空');
  }
  const payload = {
    source: 'bundle',
    region: reg,
    songs,
    regionInfo: null,
    versionNames: Array.isArray(raw.versionNames) ? raw.versionNames : [],
    sourceUpdatedAt: raw.sourceUpdatedAt || null,
    fetchedAt: Date.now(),
    hasCovers: true,
  };
  if (canPersist()) saveCachedWithTTL(cacheKey, payload);
  return { ...payload, fromCache: false };
}

async function fetchMagicSource(gameVer, region, forceRefresh, onStatus, canPersist) {
  const reg = region === 'jp' ? 'jp' : 'intl';
  const dbVer = MAGIC_URLS[gameVer] ? gameVer : LATEST_DB_VERSION;
  const magicKey = `src_magic_${dbVer}_${reg}`;
  const regionKey = `songinfo_${reg}`;

  const cached = loadCachedWithTTL(magicKey);
  if (!forceRefresh && cached && cached.fresh && (!cached.data?.region || cached.data.region === reg)) {
    return { ...cached.data, fromCache: true };
  }

  onStatus?.(`正在下載 myjian 定數表 (v${dbVer} · ${reg.toUpperCase()})...`);
  const [{ data: songs, lastModified }, regionInfo] = await Promise.all([
    fetchJsonSafe(MAGIC_URLS[dbVer], true),
    (async () => {
      const cachedRegion = loadCachedWithTTL(regionKey);
      if (!forceRefresh && cachedRegion && cachedRegion.fresh) return cachedRegion.data;
      try {
        const ri = await fetchJsonSafe(`${MAI_TOOLS_BASE_URL}/data/song-info/${reg}.json`);
        if (canPersist()) saveCachedWithTTL(regionKey, ri);
        return ri;
      } catch {
        return cachedRegion ? cachedRegion.data : null;
      }
    })(),
  ]);

  if (!Array.isArray(songs) || !songs.length) {
    throw new Error('magic.json 格式無效或為空');
  }
  for (const s of songs) {
    if (!s.genre) s.genre = getGenreFromNickname(s.nickname || s.name);
  }

  const payload = {
    source: 'magic',
    region: reg,
    songs,
    regionInfo,
    versionNames: [],
    sourceUpdatedAt: lastModified,
    fetchedAt: Date.now(),
  };
  if (canPersist()) saveCachedWithTTL(magicKey, payload);
  return { ...payload, fromCache: false };
}

async function fetchDxRatingSource(region, forceRefresh, onStatus, onMetaExtracted = null, canPersist = () => true) {
  const reg = region === 'jp' ? 'jp' : 'intl';
  const key = `src_dxrating_${reg}`;
  const cached = loadCachedWithTTL(key);
  if (!forceRefresh && cached && cached.fresh && cached.data?.hasCovers) {
    return { ...cached.data, fromCache: true };
  }

  onStatus?.('正在下載 DXRating v1 API 曲庫...');
  let raw;
  try {
    raw = await fetchJsonSafe(DXRATING_API_URL);
  } catch (e) {
    console.warn('[B50 Private] DXRating API failed, trying GitHub raw:', e);
    onStatus?.('DXRating API 無回應，改試 GitHub 鏡像...');
    raw = await fetchJsonSafe(DXRATING_GITHUB_URL);
  }
  const normalized = normalizeFromDxRating(raw, reg);
  if (!normalized.songs.length) {
    throw new Error('DXRating 曲庫解析失敗或為空');
  }
  try {
    const meta = extractDxrMeta(raw);
    if (canPersist()) {
      saveCachedWithSizeGuard('src_dxr_meta_v1', meta);
      if (onMetaExtracted) onMetaExtracted(meta);
    }
  } catch (e) {
    console.warn('[B50 Private] extractDxrMeta failed:', e);
  }
  const payload = {
    source: 'dxrating',
    region: reg,
    songs: normalized.songs,
    regionInfo: null,
    versionNames: normalized.versionNames,
    sourceUpdatedAt: normalized.sourceUpdatedAt,
    fetchedAt: Date.now(),
    hasCovers: true,
  };
  if (canPersist()) saveCachedWithTTL(key, payload);
  return { ...payload, fromCache: false };
}

async function fetchOtogeSource(gameVer, region, forceRefresh, onStatus, canPersist = () => true) {
  const reg = region === 'jp' ? 'jp' : 'intl';
  const key = `src_otoge_${reg}`;
  const cached = loadCachedWithTTL(key);
  if (!forceRefresh && cached && cached.fresh && cached.data?.hasCovers) {
    return { ...cached.data, fromCache: true };
  }

  onStatus?.(`正在下載 otoge-db (${reg.toUpperCase()}) 曲庫...`);
  const url = OTOGE_DB_URLS[reg] || OTOGE_DB_URLS.jp;
  const raw = await fetchJsonSafe(url);
  const normalized = normalizeFromOtogeDb(raw, gameVer);
  if (!normalized.songs.length) {
    throw new Error('otoge-db 曲庫解析失敗或為空');
  }
  const payload = {
    source: 'otoge',
    region: reg,
    songs: normalized.songs,
    regionInfo: null,
    versionNames: [],
    sourceUpdatedAt: null,
    fetchedAt: Date.now(),
    hasCovers: true,
  };
  if (canPersist()) saveCachedWithTTL(key, payload);
  return { ...payload, fromCache: false };
}

export function getSourceOrder(preferred, gameVer = LATEST_DB_VERSION) {
  if (preferred === 'magic') return ['magic', 'bundle', 'dxrating', 'otoge'];
  if (preferred === 'dxrating') return ['dxrating', 'bundle', 'magic', 'otoge'];
  if (preferred === 'otoge') return ['otoge', 'bundle', 'dxrating', 'magic'];
  if (gameVer < LATEST_DB_VERSION && MAGIC_URLS[gameVer]) {
    return ['magic', 'dxrating', 'otoge'];
  }
  return ['bundle', 'magic', 'dxrating', 'otoge'];
}

export async function loadSongDatabase(gameVer, region, onStatus, options = {}) {
  const reg = region === 'jp' ? 'jp' : 'intl';
  const preferred = options.preferredSource || 'auto';
  const forceRefresh = Boolean(options.forceRefresh);
  const onMetaExtracted = options.onMetaExtracted || null;
  const startEpoch = getCacheEpoch();
  const extShouldPersist = typeof options.shouldPersist === 'function' ? options.shouldPersist : null;
  const canPersist = () => isCurrentCacheEpoch(startEpoch) && (!extShouldPersist || extShouldPersist());
  const order = getSourceOrder(preferred, gameVer);
  const errors = [];
  let payload = null;
  let usedFallbackSource = false;

  for (let i = 0; i < order.length; i++) {
    const src = order[i];
    try {
      if (src === 'bundle') {
        payload = await fetchBundleSource(gameVer, reg, forceRefresh, onStatus, canPersist);
      } else if (src === 'magic') {
        payload = await fetchMagicSource(gameVer, reg, forceRefresh, onStatus, canPersist);
      } else if (src === 'dxrating') {
        payload = await fetchDxRatingSource(reg, forceRefresh, onStatus, onMetaExtracted, canPersist);
      } else if (src === 'otoge') {
        payload = await fetchOtogeSource(gameVer, reg, forceRefresh, onStatus, canPersist);
      }
      // bundle 若未發佈而退回 magic 屬於正常無感切換，唔視為警告錯誤
      usedFallbackSource = i > 0 && !(order[0] === 'bundle' && i === 1);
      break;
    } catch (e) {
      console.warn(`[B50 Private] source "${src}" failed:`, e);
      if (src !== 'bundle' || preferred === 'bundle') {
        errors.push(`${SOURCE_LABELS[src] || src}: ${e.message}`);
      }
    }
  }

  if (!payload) {
    const magicVer = MAGIC_URLS[gameVer] ? gameVer : LATEST_DB_VERSION;
    for (const src of order) {
      if (src === 'magic') {
        const scopedExpired = loadCachedWithTTL(`src_magic_${magicVer}_${reg}`);
        if (
          scopedExpired &&
          scopedExpired.data &&
          Array.isArray(scopedExpired.data.songs) &&
          (!scopedExpired.data.region || scopedExpired.data.region === reg)
        ) {
          payload = { ...scopedExpired.data, fromCache: true, isExpiredCache: true };
          usedFallbackSource = true;
          break;
        }
        // 舊版無 region 快取只可作離線備援且丟棄可能錯區服嘅 regionInfo
        const legacyExpired = loadCachedWithTTL(`src_magic_${magicVer}`);
        if (legacyExpired && legacyExpired.data && Array.isArray(legacyExpired.data.songs)) {
          payload = {
            ...legacyExpired.data,
            region: reg,
            regionInfo: null,
            fromCache: true,
            isExpiredCache: true,
          };
          usedFallbackSource = true;
          break;
        }
        continue;
      }
      const key = src === 'bundle' ? `src_bundle_${reg}_v1` : `src_${src}_${reg}`;
      const expired = loadCachedWithTTL(key);
      if (expired && expired.data && Array.isArray(expired.data.songs)) {
        payload = { ...expired.data, fromCache: true, isExpiredCache: true };
        usedFallbackSource = true;
        break;
      }
    }
  }

  if (!payload) {
    throw new Error(`無法載入任何定數來源（${errors.join('；')}）`);
  }

  if (Array.isArray(payload.versionNames) && payload.versionNames.length && canPersist()) {
    setDynamicVersionNames(payload.versionNames);
  }

  const db = new SongDatabase(gameVer, reg);
  let maxDebut = 0;
  for (const song of payload.songs || []) {
    if (song.debut > maxDebut) maxDebut = song.debut;
    if (!song.genre) {
      song.genre = getGenreFromNickname(song.nickname || song.name);
    }
    db.insertOrUpdateSong(song);
  }

  if (payload.regionInfo) {
    ['standard', 'dx'].forEach((ctName, idx) => {
      const songsByVer = payload.regionInfo[ctName];
      if (!songsByVer) return;
      const icosByVer = payload.regionInfo[ctName + 'Ico'] || {};
      for (const vStr of Object.keys(songsByVer)) {
        const vInt = parseInt(vStr, 10);
        const list = songsByVer[vStr] || [];
        const icos = icosByVer[vStr] || [];
        list.forEach((name, i) => {
          db.updateSong({ name, dx: idx, debut: vInt, ico: icos[i] });
        });
      }
    });
  }

  for (const removed of getRemovedSongs(reg, gameVer)) {
    db.deleteSong(removed);
  }

  return {
    db,
    dbVer: maxDebut || LATEST_DB_VERSION,
    isFallbackVer: maxDebut > 0 && maxDebut < gameVer,
    source: payload.source,
    sourceUpdatedAt: payload.sourceUpdatedAt || null,
    fetchedAt: payload.fetchedAt || Date.now(),
    usedFallbackSource,
    fallbackErrors: usedFallbackSource ? errors : [],
    isExpiredCache: Boolean(payload.isExpiredCache),
    songCount: payload.songs.length,
  };
}

// 方案 D：優先下載預編譯精簡版 DXRating 標籤/別名包（省去下載及解析數 MB 原始 dxdata.json）
export async function fetchDxrMetaFast(forceRefresh = false, shouldPersist = null) {
  const startEpoch = getCacheEpoch();
  const canPersist = () =>
    isCurrentCacheEpoch(startEpoch) && (typeof shouldPersist !== 'function' || shouldPersist());
  const cached = loadCachedWithTTL('src_dxr_meta_v1');
  if (!forceRefresh && cached && cached.fresh && cached.data?.sheetMeta) {
    return decorateDxrMetaWithSearchIndex(cached.data);
  }
  try {
    const precompiled = await fetchJsonSafe(BUNDLE_DXR_META_URL);
    if (precompiled && precompiled.sheetMeta) {
      const meta = decorateDxrMetaWithSearchIndex({
        ...precompiled,
        fetchedAt: Date.now(),
      });
      if (canPersist()) saveCachedWithSizeGuard('src_dxr_meta_v1', meta);
      return meta;
    }
  } catch (e) {
    console.warn('[B50 Private] precompiled dxr-meta unavailable, falling back to upstream:', e.message);
  }

  let raw;
  try {
    raw = await fetchJsonSafe(DXRATING_API_URL);
  } catch (e) {
    console.warn('[B50 Private] dxrMeta API failed, trying GitHub raw:', e);
    raw = await fetchJsonSafe(DXRATING_GITHUB_URL);
  }
  const meta = extractDxrMeta(raw);
  if (canPersist()) saveCachedWithSizeGuard('src_dxr_meta_v1', meta);
  return meta;
}

// 方案 D：優先下載預編譯精簡版 maimai 機舖包（並預先建立搜尋索引）
export async function fetchArcadesFast(forceRefresh = false, shouldPersist = null) {
  const startEpoch = getCacheEpoch();
  const canPersist = () =>
    isCurrentCacheEpoch(startEpoch) && (typeof shouldPersist !== 'function' || shouldPersist());
  const cached = loadCachedWithTTL('arcades_v1');
  if (!forceRefresh && cached && cached.fresh && Array.isArray(cached.data?.venues)) {
    return {
      venues: indexArcadeVenues(cached.data.venues),
      fetchedAt: cached.data.fetchedAt || null,
    };
  }
  try {
    const precompiled = await fetchJsonSafe(BUNDLE_ARCADES_URL);
    if (Array.isArray(precompiled?.venues) && precompiled.venues.length) {
      const payload = {
        venues: precompiled.venues,
        fetchedAt: precompiled.fetchedAt || Date.now(),
      };
      if (canPersist()) saveCachedWithSizeGuard('arcades_v1', payload);
      return {
        venues: indexArcadeVenues(payload.venues),
        fetchedAt: payload.fetchedAt,
      };
    }
  } catch (e) {
    console.warn('[B50 Private] precompiled arcades unavailable, falling back to upstream:', e.message);
  }

  const raw = await fetchJsonSafe(DXRATING_ARCADES_URL);
  const parsed = extractArcades(raw);
  if (!parsed.venues.length) throw new Error('機舖資料為空');
  if (canPersist()) saveCachedWithSizeGuard('arcades_v1', parsed);
  return {
    venues: indexArcadeVenues(parsed.venues),
    fetchedAt: parsed.fetchedAt,
  };
}
