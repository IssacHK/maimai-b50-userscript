import {
  DX_STAR_DEFS,
  LATEST_DB_VERSION,
  PLATE_PREFIX,
} from './constants.mjs';
import {
  getCoverUrls,
  getDxStars,
  getOfficialLevelBucket,
  getRankByAchv,
  getRecordKey,
  getRemovedSongs,
  getSongKey,
  getVersionName,
  normalizeSongName,
} from './utils.mjs';

// =========================================================================
// 方案 B：基於 WeakMap 嘅個人統計與完成表快取（切分頁、轉篩選 O(1) 零重掃曲庫）
// =========================================================================

const recordsMemoStore = new WeakMap();

function getRecordsMemoMap(records) {
  if (!records || typeof records !== 'object') return null;
  let m = recordsMemoStore.get(records);
  if (!m) {
    m = new Map();
    recordsMemoStore.set(records, m);
  }
  return m;
}

function getBestByKeyForRecords(records) {
  const memo = getRecordsMemoMap(records);
  if (memo && memo.has('__bestByKey')) return memo.get('__bestByKey');
  const bestByKey = new Map();
  for (const r of records || []) {
    const k = getRecordKey(r);
    const prev = bestByKey.get(k);
    if (!prev || r.achievement > prev.achievement) {
      bestByKey.set(k, r);
    }
  }
  if (memo) memo.set('__bestByKey', bestByKey);
  return bestByKey;
}

export function getPlateOptions(maxVer) {
  const opts = [{ key: 'mai', label: '舞（maimai～FiNALE，含 Re:M）' }];
  const top = Math.max(LATEST_DB_VERSION, maxVer || LATEST_DB_VERSION);
  for (let v = top; v >= 1; v--) {
    if (v === 1) {
      opts.push({ key: '1', label: '真（maimai + PLUS）' });
    } else if (PLATE_PREFIX[v]) {
      opts.push({ key: String(v), label: `${PLATE_PREFIX[v]}（${getVersionName(v)}）` });
    } else {
      opts.push({ key: String(v), label: `${getVersionName(v)}（v${v}）` });
    }
  }
  return opts;
}

export function getPlateShortTitle(plateKey) {
  if (plateKey === 'mai') return '舞';
  const v = parseInt(plateKey, 10);
  return PLATE_PREFIX[v] || getVersionName(v);
}

export function buildLevelBoardData(baseDb, records, region, gameVer, targetBucket) {
  const memo = getRecordsMemoMap(records);
  const memoKey = `board:${baseDb?.rev || 0}:${region}:${gameVer}:${targetBucket}`;
  if (memo && memo.has(memoKey)) return memo.get(memoKey);

  const removed = new Set(getRemovedSongs(region, gameVer));
  const bestByKey = getBestByKeyForRecords(records);

  const items = [];
  const seen = new Set();
  const scan = (map) => {
    if (!map) return;
    map.forEach((song) => {
      if (!song || !song.name || removed.has(song.name)) return;
      const lvArr = Array.isArray(song.lv) ? song.lv : [];
      for (let diff = 0; diff < Math.min(5, lvArr.length); diff++) {
        const rawLv = lvArr[diff];
        if (typeof rawLv !== 'number' || rawLv === 0) continue;
        const bucket = getOfficialLevelBucket(rawLv, gameVer);
        if (bucket !== targetBucket) continue;
        const k = getSongKey(song.name, song.genre, song.dx, diff);
        if (seen.has(k)) continue;
        seen.add(k);
        const rec = bestByKey.get(k) || null;
        const absLv = Math.abs(rawLv);
        const decKey = (Math.round(absLv * 10) / 10).toFixed(1);
        const subLabel = `.${decKey.split('.')[1] || '0'}`;
        items.push({
          key: k,
          songName: song.name,
          genre: song.genre || '',
          chartType: song.dx,
          difficulty: diff,
          level: absLv,
          decKey,
          subLabel,
          isEstimated: rawLv < 0,
          debut: song.debut,
          version: song.debut,
          coverUrls: rec?.coverUrls || getCoverUrls({ songName: song.name }, song),
          rec,
          played: Boolean(rec),
          achievement: rec ? rec.achievement : 0,
          rankTitle: rec ? rec.rankTitle || getRankByAchv(rec.achievement).title : '',
          fcap: rec ? rec.fcap : null,
          sync: rec ? rec.sync : null,
        });
      }
    });
  };
  if (baseDb) {
    scan(baseDb.standardMap);
    scan(baseDb.dxMap);
  }

  const stats = {
    all: items.length,
    clear: 0,
    s: 0, sp: 0, ss: 0, ssp: 0, sss: 0, sssp: 0,
    sync: 0, fc: 0, fcp: 0, ap: 0, app: 0,
    fs: 0, fsp: 0, fdx: 0, fdxp: 0,
  };
  const groupMap = new Map();
  for (const it of items) {
    if (it.played && it.achievement >= 80) stats.clear++;
    if (it.achievement >= 97.0) stats.s++;
    if (it.achievement >= 98.0) stats.sp++;
    if (it.achievement >= 99.0) stats.ss++;
    if (it.achievement >= 99.5) stats.ssp++;
    if (it.achievement >= 100.0) stats.sss++;
    if (it.achievement >= 100.5) stats.sssp++;
    if (it.sync) stats.sync++;
    if (['FC', 'FC+', 'AP', 'AP+'].includes(it.fcap)) stats.fc++;
    if (['FC+', 'AP', 'AP+'].includes(it.fcap)) stats.fcp++;
    if (['AP', 'AP+'].includes(it.fcap)) stats.ap++;
    if (it.fcap === 'AP+') stats.app++;
    if (['FS', 'FS+', 'FSD', 'FSD+'].includes(it.sync)) stats.fs++;
    if (['FS+', 'FSD', 'FSD+'].includes(it.sync)) stats.fsp++;
    if (['FSD', 'FSD+'].includes(it.sync)) stats.fdx++;
    if (it.sync === 'FSD+') stats.fdxp++;

    if (!groupMap.has(it.decKey)) groupMap.set(it.decKey, []);
    groupMap.get(it.decKey).push(it);
  }

  const groups = Array.from(groupMap.entries())
    .sort((a, b) => parseFloat(b[0]) - parseFloat(a[0]))
    .map(([decKey, list]) => {
      list.sort((a, b) => b.achievement - a.achievement || a.songName.localeCompare(b.songName));
      return { decKey, subLabel: `.${decKey.split('.')[1] || '0'}`, items: list };
    });

  const out = { bucket: targetBucket, items, groups, stats };
  if (memo) memo.set(memoKey, out);
  return out;
}

export function matchPlateRecords(baseDb, records, region, gameVer, plateKey) {
  const memo = getRecordsMemoMap(records);
  const memoKey = `plate:${baseDb?.rev || 0}:${region}:${gameVer}:${plateKey}`;
  if (memo && memo.has(memoKey)) return memo.get(memoKey);

  const removed = new Set(getRemovedSongs(region, gameVer));
  const bestByKey = getBestByKeyForRecords(records);

  const isMai = plateKey === 'mai';
  const targetVer = isMai ? -1 : parseInt(plateKey, 10);
  const diffs = isMai ? [0, 1, 2, 3, 4] : [0, 1, 2, 3];
  const items = [];
  const seen = new Set();

  const scanMap = (map) => {
    if (!map) return;
    map.forEach((song) => {
      if (!song || !song.name || removed.has(song.name)) return;
      const inVer = isMai
        ? song.debut >= 0 && song.debut <= 12
        : targetVer === 1
          ? song.debut === 0 || song.debut === 1
          : song.debut === targetVer;
      if (!inVer) return;
      for (const diff of diffs) {
        const rawLv = song.lv?.[diff];
        if (typeof rawLv !== 'number' || rawLv === 0) continue;
        const k = getSongKey(song.name, song.genre, song.dx, diff);
        if (seen.has(k)) continue;
        seen.add(k);
        const rec = bestByKey.get(k) || null;
        items.push({
          key: k,
          songName: song.name,
          genre: song.genre || '',
          chartType: song.dx,
          difficulty: diff,
          level: Math.abs(rawLv),
          isEstimated: rawLv < 0,
          debut: song.debut,
          rec,
          achv: rec ? rec.achievement : 0,
          fcap: rec ? rec.fcap : null,
          sync: rec ? rec.sync : null,
        });
      }
    });
  };

  if (baseDb) {
    scanMap(baseDb.standardMap);
    scanMap(baseDb.dxMap);
  }

  const criteria = [
    { id: 'clear', label: 'CLEAR (80%+)', check: (it) => it.achv >= 80 },
    { id: 'fc', label: '極 (FC)', check: (it) => ['FC', 'FC+', 'AP', 'AP+'].includes(it.fcap) },
    { id: 'sss', label: '将 (SSS)', check: (it) => it.achv >= 100 },
    { id: 'ap', label: '神 (AP)', check: (it) => ['AP', 'AP+'].includes(it.fcap) },
    { id: 'fsd', label: '舞舞 (FSD)', check: (it) => ['FSD', 'FSD+'].includes(it.sync) },
  ];

  const total = items.length;
  const summary = criteria.map((c) => {
    const done = items.reduce((acc, it) => acc + (c.check(it) ? 1 : 0), 0);
    return { id: c.id, label: c.label, done, total, pct: total ? (done / total) * 100 : 0 };
  });

  const out = { items, total, summary, criteria, diffs };
  if (memo) memo.set(memoKey, out);
  return out;
}

export function computeLevelRankMatrix(baseDb, records, region, gameVer, showLowLevels) {
  const memo = getRecordsMemoMap(records);
  const memoKey = `matrix:${baseDb?.rev || 0}:${region}:${gameVer}:${showLowLevels ? 1 : 0}`;
  if (memo && memo.has(memoKey)) return memo.get(memoKey);

  const order = showLowLevels
    ? ['15', '14+', '14', '13+', '13', '12+', '12', '11+', '11', '10+', '10', '9+', '9', '8+', '8', '7+', '7']
    : ['15', '14+', '14', '13+', '13', '12+', '12'];
  const rowMap = new Map();
  for (const b of order) {
    rowMap.set(b, {
      bucket: b,
      total: 0,
      played: 0,
      sssp: 0,
      sss: 0,
      ssp: 0,
      ss: 0,
      sp: 0,
      s: 0,
      ap: 0,
      fc: 0,
    });
  }

  const removed = new Set(getRemovedSongs(region, gameVer));
  if (baseDb) {
    const seenDb = new Set();
    const scan = (map) => {
      map.forEach((song) => {
        if (!song || !song.name || removed.has(song.name)) return;
        for (let d = 0; d < Math.min(5, (song.lv || []).length); d++) {
          const rawLv = song.lv[d];
          if (typeof rawLv !== 'number' || rawLv === 0) continue;
          const k = getSongKey(song.name, song.genre, song.dx, d);
          if (seenDb.has(k)) continue;
          seenDb.add(k);
          const b = getOfficialLevelBucket(rawLv, gameVer);
          if (b && rowMap.has(b)) rowMap.get(b).total++;
        }
      });
    };
    scan(baseDb.standardMap);
    scan(baseDb.dxMap);
  }

  for (const r of records || []) {
    const b = getOfficialLevelBucket(r.level, gameVer);
    if (!b || !rowMap.has(b)) continue;
    const row = rowMap.get(b);
    row.played++;
    if (r.achievement >= 100.5) row.sssp++;
    if (r.achievement >= 100.0) row.sss++;
    if (r.achievement >= 99.5) row.ssp++;
    if (r.achievement >= 99.0) row.ss++;
    if (r.achievement >= 98.0) row.sp++;
    if (r.achievement >= 97.0) row.s++;
    if (['AP', 'AP+'].includes(r.fcap)) row.ap++;
    if (['FC', 'FC+', 'AP', 'AP+'].includes(r.fcap)) row.fc++;
  }

  const out = order.map((b) => rowMap.get(b));
  if (memo) memo.set(memoKey, out);
  return out;
}

export function computeDxStarStats(records) {
  const memo = getRecordsMemoMap(records);
  if (memo && memo.has('dxstars')) return memo.get('dxstars');

  const counts = {};
  DX_STAR_DEFS.forEach((d) => {
    counts[d.stars] = 0;
  });
  const withDx = [];
  let ratioSum = 0;
  for (const r of records || []) {
    if (r.dxscore && typeof r.dxscore.ratio === 'number' && r.dxscore.max > 0) {
      const stars = getDxStars(r.dxscore.ratio);
      counts[stars] = (counts[stars] || 0) + 1;
      ratioSum += r.dxscore.ratio;
      withDx.push({ ...r, dxStars: stars });
    }
  }
  withDx.sort((a, b) => b.dxscore.ratio - a.dxscore.ratio || b.level - a.level);
  const out = {
    totalWithDx: withDx.length,
    totalPlayed: (records || []).length,
    avgRatio: withDx.length ? (ratioSum / withDx.length) * 100 : 0,
    counts,
    topList: withDx.slice(0, 15),
  };
  if (memo) memo.set('dxstars', out);
  return out;
}

export function computeTagStats(records, dxrMeta) {
  if (!dxrMeta || !dxrMeta.sheetMeta || !dxrMeta.tags) return [];
  const memo = getRecordsMemoMap(records);
  const memoKey = `tags:${dxrMeta.updatedAt || dxrMeta.fetchedAt || 'v1'}`;
  if (memo && memo.has(memoKey)) return memo.get(memoKey);

  const byTag = new Map();
  for (const r of records || []) {
    const k = getRecordKey(r);
    const tup = dxrMeta.sheetMeta[k];
    const tagIds = tup && Array.isArray(tup[9]) ? tup[9] : null;
    if (!tagIds || !tagIds.length) continue;
    for (const tid of tagIds) {
      const tInfo = dxrMeta.tags[tid];
      if (!tInfo) continue;
      let bucket = byTag.get(tid);
      if (!bucket) {
        const grp = dxrMeta.tagGroups?.[tInfo.groupId] || { name: '其他', color: '#7dd3fc' };
        bucket = {
          id: tid,
          name: tInfo.name,
          desc: tInfo.desc,
          groupId: tInfo.groupId,
          groupName: grp.name,
          color: grp.color,
          count: 0,
          achvSum: 0,
          rtSum: 0,
          sssp: 0,
          records: [],
        };
        byTag.set(tid, bucket);
      }
      bucket.count++;
      bucket.achvSum += r.achievement;
      bucket.rtSum += r.intRating || 0;
      if (r.achievement >= 100.5) bucket.sssp++;
      bucket.records.push(r);
    }
  }
  const list = Array.from(byTag.values()).map((b) => {
    const sorted = b.records.slice().sort((x, y) => y.achievement - x.achievement);
    return {
      ...b,
      avgAchv: b.count ? b.achvSum / b.count : 0,
      avgRating: b.count ? b.rtSum / b.count : 0,
      best: sorted.slice(0, 3),
      worst: sorted.slice(-3).reverse(),
    };
  });
  list.sort((a, b) => a.groupId - b.groupId || a.avgAchv - b.avgAchv);
  if (memo) memo.set(memoKey, list);
  return list;
}

export function extractSheetMeta(dxrMeta, rec) {
  if (!dxrMeta || !dxrMeta.sheetMeta || !rec) return null;
  const k = getRecordKey(rec);
  const tup = dxrMeta.sheetMeta[k];
  if (!tup) return null;
  const tagIds = Array.isArray(tup[9]) ? tup[9] : [];
  const tags = tagIds
    .map((id) => {
      const t = dxrMeta.tags?.[id];
      if (!t) return null;
      const g = dxrMeta.tagGroups?.[t.groupId] || { name: '', color: '#7dd3fc' };
      return { id, name: t.name, desc: t.desc, groupId: t.groupId, groupName: g.name, color: g.color };
    })
    .filter(Boolean)
    .sort((a, b) => (a.groupId || 9) - (b.groupId || 9));
  return {
    total: tup[0] || 0,
    tap: tup[1] || 0,
    hold: tup[2] || 0,
    slide: tup[3] || 0,
    touch: tup[4] || 0,
    brk: tup[5] || 0,
    designer: tup[6] || '',
    bpm: tup[7] || 0,
    releaseDate: tup[8] || '',
    tags,
  };
}

export function extractAliasesForSong(dxrMeta, songName) {
  if (!dxrMeta || !dxrMeta.aliasesBySong || !songName) return [];
  const list = dxrMeta.aliasesBySong[normalizeSongName(songName)];
  return Array.isArray(list) ? list : [];
}
