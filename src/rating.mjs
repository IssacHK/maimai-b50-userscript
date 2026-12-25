import {
  ChartType,
  GameVersion,
  NUM_TOP_NEW,
  NUM_TOP_OLD,
  RANK_DEFS,
  RANK_SSS_PLUS,
} from './constants.mjs';
import { createDbOverlay } from './db.mjs';
import {
  getCoverUrls,
  getRankByAchv,
  getRankIndex,
  getRating,
  getRecordKey,
  getRemovedSongs,
  getSongKey,
  normalizeSongName,
} from './utils.mjs';

export function compareByRating(a, b) {
  return b.rating - a.rating || b.level - a.level || b.achievement - a.achievement;
}

export function matchesSongQuery(rec, lowerQuery, dxrMeta = null) {
  if (!lowerQuery) return true;
  const searchBase = rec._searchBase || (rec._searchBase = String(rec.songName || '').toLowerCase());
  if (searchBase.includes(lowerQuery)) return true;
  if (!dxrMeta) return false;
  const norm = rec._normName || (rec._normName = normalizeSongName(rec.songName));
  const aliasHay = dxrMeta.aliasSearchBySong?.[norm];
  if (typeof aliasHay === 'string') {
    return aliasHay.includes(lowerQuery);
  }
  const aliases = dxrMeta.aliasesBySong?.[norm];
  return Array.isArray(aliases) && aliases.some((a) => String(a).toLowerCase().includes(lowerQuery));
}

export function getNextRatingTarget(record, floorBaseline, includeAp) {
  if (record.achievement >= RANK_SSS_PLUS.minAchv) {
    if (!includeAp || record.fcapUnknown) return null;
    if (!record.fcap || !record.fcap.includes('AP')) {
      const rating = Math.floor(record.level * RANK_SSS_PLUS.minAchv * RANK_SSS_PLUS.factor) + 1;
      if (rating > floorBaseline) {
        return {
          name: 'AP',
          delta: rating - floorBaseline,
          rating,
          cost: Math.max(0.01, (101 - record.achievement) / 2),
        };
      }
    }
    return null;
  }
  const lowIdx = Math.min(getRankIndex(record.achievement), getRankIndex(94));
  for (let i = lowIdx - 1; i >= 0; i--) {
    const rank = RANK_DEFS[i];
    if (rank.title === RANK_DEFS[i + 1].title) continue;
    const minRt = Math.floor(record.level * rank.minAchv * rank.factor);
    if (minRt > floorBaseline) {
      return {
        name: `${rank.minAchv}% (${rank.title})`,
        delta: minRt - floorBaseline,
        rating: minRt,
        cost: rank.minAchv - record.achievement,
      };
    }
  }
  return null;
}

export function computeCandidates(records, topCount, includeAp) {
  if (topCount <= 0 || !records.length) return [];
  const list = [];
  for (let i = 0; i < Math.min(topCount, records.length); i++) {
    const r = records[i];
    const t = getNextRatingTarget(r, Math.floor(r.rating), includeAp);
    if (t) list.push({ ...r, target: t, isCurrentTop: true });
  }
  const floorMin = Math.floor(records[Math.min(topCount, records.length) - 1].rating);
  for (let i = topCount; i < records.length; i++) {
    const r = records[i];
    const t = getNextRatingTarget(r, floorMin, includeAp);
    if (t) list.push({ ...r, target: t, isCurrentTop: false });
  }
  list.sort(
    (a, b) =>
      b.target.delta / b.target.cost - a.target.delta / a.target.cost ||
      b.target.delta - a.target.delta ||
      b.level - a.level
  );
  return list.slice(0, 25);
}

const UNPLAYED_RANK_TARGETS = [
  { achv: 97.0, title: 'S' },
  { achv: 98.0, title: 'S+' },
  { achv: 99.0, title: 'SS' },
  { achv: 99.5, title: 'SS+' },
  { achv: 100.0, title: 'SSS' },
  { achv: 100.5, title: 'SSS+' },
];

// 從曲庫搵出從未玩過、而且達到玩家 B15/B35 門檻評價就可以進榜推分嘅譜面
export function computeUnplayedCandidates(db, playedKeySet, newFloor, oldFloor, region, gameVer, includePrevVer) {
  const removed = new Set(getRemovedSongs(region, gameVer));
  const unplayedNew = [];
  const unplayedOld = [];
  const seen = new Set();

  const scan = (map) => {
    if (!map) return;
    map.forEach((song) => {
      if (!song || !song.name || removed.has(song.name)) return;
      const isNew = song.debut === gameVer || (includePrevVer && song.debut === gameVer - 1);
      const floor = isNew ? newFloor : oldFloor;
      const lvArr = Array.isArray(song.lv) ? song.lv : [];
      for (let diff = 0; diff < Math.min(5, lvArr.length); diff++) {
        const rawLv = lvArr[diff];
        if (typeof rawLv !== 'number' || rawLv === 0) continue;
        const k = getSongKey(song.name, song.genre, song.dx, diff);
        if (seen.has(k) || playedKeySet.has(k)) continue;
        seen.add(k);

        const level = Math.abs(rawLv);
        const isEstimated = rawLv < 0;
        const sssPlusRt = Math.floor(getRating(level, 100.5));
        if (sssPlusRt <= floor) continue;

        let req = null;
        let reqRt = 0;
        let reqRankIdx = UNPLAYED_RANK_TARGETS.length - 1;
        for (let ri = 0; ri < UNPLAYED_RANK_TARGETS.length; ri++) {
          const rk = UNPLAYED_RANK_TARGETS[ri];
          const rt = Math.floor(getRating(level, rk.achv));
          if (rt > floor) {
            req = rk;
            reqRt = rt;
            reqRankIdx = ri;
            break;
          }
        }
        if (!req) continue;

        const rec = {
          _key: k,
          _searchBase: song.name.toLowerCase(),
          _normName: normalizeSongName(song.name),
          songName: song.name,
          genre: song.genre || '',
          chartType: song.dx,
          difficulty: diff,
          level,
          isEstimated,
          version: song.debut,
          achievement: 0,
          fcap: null,
          sync: null,
          dxscore: null,
          isNew,
          isUnplayed: true,
          coverUrls: getCoverUrls({ songName: song.name }, song),
          reqRank: req.title,
          reqAchv: req.achv,
          reqRankIdx,
          reqRating: reqRt,
          floorDelta: reqRt - floor,
          sssPlusRating: sssPlusRt,
          maxDelta: sssPlusRt - floor,
        };
        if (isNew) unplayedNew.push(rec);
        else unplayedOld.push(rec);
      }
    });
  };

  scan(db.standardMap);
  scan(db.dxMap);

  const cmpEasiest = (a, b) => a.level - b.level || b.maxDelta - a.maxDelta || a.difficulty - b.difficulty;
  const cmpPotential = (a, b) => b.maxDelta - a.maxDelta || a.level - b.level || a.difficulty - b.difficulty;
  unplayedNew.sort(newFloor > 0 ? cmpEasiest : cmpPotential);
  unplayedOld.sort(oldFloor > 0 ? cmpEasiest : cmpPotential);
  return {
    unplayedNewCandidates: unplayedNew.slice(0, 60),
    unplayedOldCandidates: unplayedOld.slice(0, 60),
    unplayedNewTotal: unplayedNew.length,
    unplayedOldTotal: unplayedOld.length,
  };
}

// 方案 B：零深拷貝 analyzeRating + 惰性 Memoize 未玩候選曲與已玩候選曲
export function analyzeRating(baseDb, rawRecords, region, gameVer, overridesText) {
  const { db, overrideKeys } = createDbOverlay(baseDb, overridesText);

  const removed = new Set(getRemovedSongs(region, gameVer));
  const includePrevVer = gameVer >= GameVersion.CiRCLE;
  const newRecords = [];
  const oldRecords = [];
  const playedKeySet = new Set();
  let estimatedCount = 0;
  let unknownFcapTargetCount = 0;

  for (const rec of rawRecords) {
    if (removed.has(rec.songName)) continue;
    const recKey = getRecordKey(rec);
    playedKeySet.add(recKey);
    const props = db ? db.getSongProperties(rec.songName, rec.genre, rec.chartType) : null;
    const rawLv = props && typeof props.lv[rec.difficulty] === 'number' ? props.lv[rec.difficulty] : 0;

    let level;
    let isEstimated;
    const isOverride = overrideKeys.has(recKey);
    if (rawLv !== 0) {
      level = Math.abs(rawLv);
      isEstimated = rawLv < 0 && !isOverride;
    } else {
      level = Math.abs(rec.fallbackLevel || 1);
      isEstimated = true;
    }

    const baseRating = getRating(level, rec.achievement);
    const apBonus = includePrevVer && rec.fcap && rec.fcap.includes('AP') ? 1 : 0;
    const rankTitle = getRankByAchv(rec.achievement).title;
    const isNew = props
      ? props.debut === gameVer || (includePrevVer && props.debut === gameVer - 1)
      : rec.chartType === ChartType.DX;

    const enriched = {
      ...rec,
      _key: recKey,
      _searchBase: rec._searchBase || String(rec.songName || '').toLowerCase(),
      _normName: rec._normName || normalizeSongName(rec.songName),
      level,
      isEstimated,
      isOverride,
      version: props ? props.debut : -1,
      rankTitle,
      baseRating,
      apBonus,
      rating: baseRating + apBonus,
      intRating: Math.floor(baseRating + apBonus),
      isNew,
      isTarget: false,
      rankNo: 0,
      coverUrls: getCoverUrls(rec, props),
    };
    if (isNew) newRecords.push(enriched);
    else oldRecords.push(enriched);
  }

  newRecords.sort(compareByRating);
  oldRecords.sort(compareByRating);

  const newTopCount = Math.min(NUM_TOP_NEW, newRecords.length);
  const oldTopCount = Math.min(NUM_TOP_OLD, oldRecords.length);
  let newSum = 0;
  let oldSum = 0;

  for (let i = 0; i < newTopCount; i++) {
    newRecords[i].isTarget = true;
    newRecords[i].rankNo = i + 1;
    newSum += newRecords[i].intRating;
    if (newRecords[i].isEstimated) estimatedCount++;
    if (newRecords[i].fcapUnknown) unknownFcapTargetCount++;
  }
  for (let i = 0; i < oldTopCount; i++) {
    oldRecords[i].isTarget = true;
    oldRecords[i].rankNo = i + 1;
    oldSum += oldRecords[i].intRating;
    if (oldRecords[i].isEstimated) estimatedCount++;
    if (oldRecords[i].fcapUnknown) unknownFcapTargetCount++;
  }

  const newFloor = newTopCount >= NUM_TOP_NEW ? newRecords[newTopCount - 1].intRating : 0;
  const oldFloor = oldTopCount >= NUM_TOP_OLD ? oldRecords[oldTopCount - 1].intRating : 0;

  let cachedPlayedCand = null;
  let cachedUnplayed = null;
  let cachedAllRecords = null;

  const ensurePlayed = () => {
    if (!cachedPlayedCand) {
      cachedPlayedCand = {
        newCandidates: computeCandidates(newRecords, newTopCount, includePrevVer),
        oldCandidates: computeCandidates(oldRecords, oldTopCount, includePrevVer),
      };
    }
    return cachedPlayedCand;
  };

  const ensureUnplayed = () => {
    if (!cachedUnplayed) {
      cachedUnplayed = db
        ? computeUnplayedCandidates(db, playedKeySet, newFloor, oldFloor, region, gameVer, includePrevVer)
        : {
            unplayedNewCandidates: [],
            unplayedOldCandidates: [],
            unplayedNewTotal: 0,
            unplayedOldTotal: 0,
          };
    }
    return cachedUnplayed;
  };

  const result = {
    newRecords,
    oldRecords,
    newTopCount,
    oldTopCount,
    newSum,
    oldSum,
    newFloor,
    oldFloor,
    total: newSum + oldSum,
    estimatedCount,
    unknownFcapTargetCount,
    includePrevVer,
  };

  Object.defineProperties(result, {
    allRecords: {
      enumerable: false,
      get() {
        if (!cachedAllRecords) cachedAllRecords = newRecords.concat(oldRecords);
        return cachedAllRecords;
      },
    },
    newCandidates: {
      enumerable: true,
      get() {
        return ensurePlayed().newCandidates;
      },
    },
    oldCandidates: {
      enumerable: true,
      get() {
        return ensurePlayed().oldCandidates;
      },
    },
    unplayedNewCandidates: {
      enumerable: true,
      get() {
        return ensureUnplayed().unplayedNewCandidates;
      },
    },
    unplayedOldCandidates: {
      enumerable: true,
      get() {
        return ensureUnplayed().unplayedOldCandidates;
      },
    },
    unplayedNewTotal: {
      enumerable: true,
      get() {
        return ensureUnplayed().unplayedNewTotal;
      },
    },
    unplayedOldTotal: {
      enumerable: true,
      get() {
        return ensureUnplayed().unplayedOldTotal;
      },
    },
  });

  return result;
}
