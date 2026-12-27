import { DIFF_TEXT } from './constants.mjs';
import {
  getRecordKey,
  getSongKey,
  parseMaimaiPlayDate,
  pickBetterDxScore,
  pickBetterFcap,
  pickBetterSync,
} from './utils.mjs';

// =========================================================================
// 方案 A：差量同步（Delta Sync）＋ 零請求被動合併 ＋ 遊玩次數智慧累加引擎
// =========================================================================

const MAX_SEEN_FINGERPRINTS = 120;

export function buildPlaylogCursor(playlogs, prevCursor = null) {
  const prevSeen = Array.isArray(prevCursor?.seenFingerprints) ? prevCursor.seenFingerprints : [];
  const mergedSeen = [];
  const seenSet = new Set();
  for (const p of playlogs || []) {
    if (p?.fingerprint && !seenSet.has(p.fingerprint)) {
      seenSet.add(p.fingerprint);
      mergedSeen.push(p.fingerprint);
    }
  }
  for (const fp of prevSeen) {
    if (fp && !seenSet.has(fp)) {
      seenSet.add(fp);
      mergedSeen.push(fp);
    }
    if (mergedSeen.length >= MAX_SEEN_FINGERPRINTS) break;
  }
  let latestPlayTs = prevCursor?.latestPlayTs || 0;
  for (const p of playlogs || []) {
    if (p.playTs > latestPlayTs) latestPlayTs = p.playTs;
  }
  return {
    latestPlayTs,
    seenFingerprints: mergedSeen.slice(0, MAX_SEEN_FINGERPRINTS),
  };
}

/**
 * 將 /maimai-mobile/record/ 最近 50 場紀錄無損合併入現有成績快取及遊玩次數快取。
 * - 每個欄位獨立取歷史最高值：max(達成率)、best(FC/AP)、best(SYNC)、best(DX Score)
 * - 精確偵測有冇超過 50 場未同步斷層（hasPlaylogGap）
 * - 自動為已快取遊玩次數嘅譜面（及初見新歌）累加新場次次數，免重掃 50 首 musicDetail
 */
export function mergePlaylogsIntoState({
  existingRecords,
  existingTimestamp = 0,
  playlogs,
  lastCursor = null,
  playCounts = null,
}) {
  const baseList = Array.isArray(existingRecords) ? existingRecords : [];
  const logs = Array.isArray(playlogs) ? playlogs : [];
  if (!logs.length) {
    return {
      records: baseList,
      changed: false,
      updatedScoreCount: 0,
      newSongCount: 0,
      newPlayCountEvents: 0,
      hasPlaylogGap: false,
      nextCursor: lastCursor,
      touchedDifficulties: [],
    };
  }

  const byKey = new Map();
  // 同名但可能因初見無 genre 嘅輔助索引（除 Link 外 maimai 歌名 + chartType + diff 唯一）
  const byLooseKey = new Map();

  for (const r of baseList) {
    const copy = { ...r };
    const k = getRecordKey(copy);
    byKey.set(k, copy);
    if (copy.songName !== 'Link') {
      byLooseKey.set(`${copy.songName}|${copy.chartType}|${copy.difficulty}`, copy);
    }
  }

  const prevSeen = new Set(Array.isArray(lastCursor?.seenFingerprints) ? lastCursor.seenFingerprints : []);
  const cutoffTs = lastCursor?.latestPlayTs || existingTimestamp || 0;

  // 判斷 50 場係咪已經填滿且最舊嗰場仍然新過上次同步點（或缺少時間戳未能確認銜接）
  const oldestPlay = logs[logs.length - 1];
  const hasMissingPlayTs = logs.some((p) => !(p.playTs > 0));
  const hasPlaylogGap =
    logs.length >= 50 &&
    cutoffTs > 0 &&
    Boolean(oldestPlay) &&
    ((oldestPlay.playTs > cutoffTs && !prevSeen.has(oldestPlay.fingerprint)) ||
      (hasMissingPlayTs && !prevSeen.has(oldestPlay.fingerprint)));

  let updatedScoreCount = 0;
  let newSongCount = 0;
  let newPlayCountEvents = 0;
  const touchedDiffSet = new Set();

  // 由舊到新處理，確保最後遊玩時間（lastPlayed）同累加順序自然遞增
  const chronological = logs.slice().reverse();
  const brandNewKeysInBatch = new Set();

  for (const p of chronological) {
    const looseK = p.songName !== 'Link' ? `${p.songName}|${p.chartType}|${p.difficulty}` : null;
    let target = byKey.get(p.key) || (looseK ? byLooseKey.get(looseK) : null);
    const canonicalKey = target ? getRecordKey(target) : p.key;

    // 判斷呢一場係咪「上次游標之後新發生」嘅場次
    const isUnseenPlay = lastCursor
      ? !prevSeen.has(p.fingerprint) && (p.playTs >= (lastCursor.latestPlayTs || 0) || !p.playTs)
      : existingTimestamp > 0 && p.playTs > existingTimestamp;

    if (target) {
      let recChanged = false;
      if (p.achievement > target.achievement) {
        target.achievement = p.achievement;
        recChanged = true;
      }
      const nextFcap = pickBetterFcap(target.fcap, p.fcap);
      if (nextFcap !== target.fcap) {
        target.fcap = nextFcap;
        recChanged = true;
      }
      if (target.fcapUnknown && (p.achievement >= target.achievement || (nextFcap && nextFcap.includes('AP')))) {
        target.fcapUnknown = false;
        recChanged = true;
      }
      const nextSync = pickBetterSync(target.sync, p.sync);
      if (nextSync !== target.sync) {
        target.sync = nextSync;
        recChanged = true;
      }
      const nextDx = pickBetterDxScore(target.dxscore, p.dxscore);
      if (nextDx !== target.dxscore) {
        target.dxscore = nextDx;
        recChanged = true;
      }
      if (!target.imgUrl && p.imgUrl) {
        target.imgUrl = p.imgUrl;
      }
      if (recChanged) {
        updatedScoreCount++;
        touchedDiffSet.add(p.difficulty);
      }
    } else {
      target = {
        _key: canonicalKey,
        songName: p.songName,
        genre: p.genre,
        difficulty: p.difficulty,
        chartType: p.chartType,
        achievement: p.achievement,
        fcap: p.fcap,
        sync: p.sync,
        dxscore: p.dxscore,
        idx: null,
        fallbackLevel: p.fallbackLevel,
        source: 'recentDelta',
        fcapUnknown: false,
        imgUrl: p.imgUrl,
      };
      byKey.set(canonicalKey, target);
      if (looseK) byLooseKey.set(looseK, target);
      brandNewKeysInBatch.add(canonicalKey);
      newSongCount++;
      touchedDiffSet.add(p.difficulty);
    }

    // 方案 A：遊玩次數無請求差量累加（僅喺無斷層、游標可安全推進時累加，避免重複開啟同一 50 場頁面重複計數）
    if (!hasPlaylogGap && playCounts && playCounts.byKey) {
      const existingPc = playCounts.byKey[canonicalKey];
      if (brandNewKeysInBatch.has(canonicalKey)) {
        // 初見新曲（原本唔喺總成績表內）：呢批 playlog 出現幾多次就係幾多次
        if (!prevSeen.has(p.fingerprint)) {
          const curCount = Array.isArray(existingPc) ? existingPc[0] : 0;
          const prevDate = Array.isArray(existingPc) ? existingPc[1] || '' : '';
          playCounts.byKey[canonicalKey] = [
            curCount + 1,
            p.playDateStr >= prevDate ? p.playDateStr : prevDate,
          ];
          newPlayCountEvents++;
        }
      } else if (Array.isArray(existingPc) && typeof existingPc[0] === 'number' && isUnseenPlay) {
        // 已有基準遊玩次數嘅舊曲：確認呢場嘅時間唔早於上次直讀 musicDetail 嘅時間，避免重複計算
        const idxScannedAt = target.idx && playCounts.byIdx ? playCounts.byIdx[target.idx] || 0 : 0;
        const prevLastPlayedTs = parseMaimaiPlayDate(existingPc[1]);
        if (
          (!idxScannedAt || !p.playTs || p.playTs > idxScannedAt) &&
          (!prevLastPlayedTs || !p.playTs || p.playTs >= prevLastPlayedTs)
        ) {
          const prevDate = existingPc[1] || '';
          playCounts.byKey[canonicalKey] = [
            existingPc[0] + 1,
            p.playDateStr >= prevDate ? p.playDateStr : prevDate,
          ];
          newPlayCountEvents++;
        }
      }
    }
  }

  const nextCursor = hasPlaylogGap ? lastCursor : buildPlaylogCursor(logs, lastCursor);
  const changed = updatedScoreCount > 0 || newSongCount > 0 || newPlayCountEvents > 0;

  return {
    records: changed ? Array.from(byKey.values()) : baseList,
    changed,
    updatedScoreCount,
    newSongCount,
    newPlayCountEvents,
    hasPlaylogGap,
    nextCursor,
    touchedDifficulties: Array.from(touchedDiffSet),
  };
}

/**
 * 將玩家正瀏覽嘅單一難度／分類成績頁（musicGenre/search）順手無損合併入現有快取（補齊 idx / sync / dxscore 及最新分數）
 */
export function mergeScorePageIntoRecords(existingRecords, pageRecords) {
  const baseList = Array.isArray(existingRecords) ? existingRecords : [];
  const incoming = Array.isArray(pageRecords) ? pageRecords : [];
  if (!baseList.length || !incoming.length) {
    return { records: baseList, changedCount: 0 };
  }

  const byKey = new Map();
  const byLooseKey = new Map();
  for (const r of baseList) {
    const copy = { ...r };
    const k = getRecordKey(copy);
    byKey.set(k, copy);
    if (copy.songName !== 'Link') {
      byLooseKey.set(`${copy.songName}|${copy.chartType}|${copy.difficulty}`, copy);
    }
  }

  let changedCount = 0;
  for (const inc of incoming) {
    const incKey = getRecordKey(inc);
    const looseK = inc.songName !== 'Link' ? `${inc.songName}|${inc.chartType}|${inc.difficulty}` : null;
    const existing = byKey.get(incKey) || (looseK ? byLooseKey.get(looseK) : null);
    if (!existing) {
      byKey.set(incKey, { ...inc, _key: incKey });
      if (looseK) byLooseKey.set(looseK, byKey.get(incKey));
      changedCount++;
      continue;
    }

    let mod = false;
    // 若先前初見紀錄缺少 genre 或 idx，由完整清單補齊並修正 canonical key
    if (!existing.genre && inc.genre) {
      byKey.delete(getRecordKey(existing));
      existing.genre = inc.genre;
      existing._key = getSongKey(existing.songName, existing.genre, existing.chartType, existing.difficulty);
      byKey.set(existing._key, existing);
      mod = true;
    }
    if (!existing.idx && inc.idx) {
      existing.idx = inc.idx;
      mod = true;
    }
    if (inc.achievement > existing.achievement) {
      existing.achievement = inc.achievement;
      mod = true;
    }
    const nextFcap = pickBetterFcap(existing.fcap, inc.fcap);
    if (nextFcap !== existing.fcap) {
      existing.fcap = nextFcap;
      mod = true;
    }
    if (existing.fcapUnknown) {
      existing.fcapUnknown = false;
      mod = true;
    }
    const nextSync = pickBetterSync(existing.sync, inc.sync);
    if (nextSync !== existing.sync) {
      existing.sync = nextSync;
      mod = true;
    }
    const nextDx = pickBetterDxScore(existing.dxscore, inc.dxscore);
    if (nextDx !== existing.dxscore) {
      existing.dxscore = nextDx;
      mod = true;
    }
    if (mod) changedCount++;
  }

  return {
    records: changedCount > 0 ? Array.from(byKey.values()) : baseList,
    changedCount,
  };
}

/**
 * 數學一致性校驗：確認差量合併後嘅 B50 Rating 與官網公式 Rating 完全吻合
 */
export function verifyDeltaConsistency({
  ratingData,
  officialRating,
  hasPlaylogGap,
  isFallbackVer = false,
  playlogCount = null,
}) {
  if (typeof playlogCount === 'number' && playlogCount <= 0) {
    return { ok: false, reason: '最近遊玩紀錄解析出 0 筆，自動退回完整掃描' };
  }
  if (hasPlaylogGap) {
    return { ok: false, reason: '超過 50 場未同步，自動補齊完整難度表' };
  }
  if (!ratingData) {
    return { ok: false, reason: '尚未計算 Rating' };
  }
  // 只有當定數表無缺版、B50 內無估算定數且無未知 AP 曲目時，本地計算值先必定等於公式 Rating
  if (
    typeof officialRating === 'number' &&
    officialRating > 0 &&
    !isFallbackVer &&
    ratingData.estimatedCount === 0 &&
    ratingData.unknownFcapTargetCount === 0 &&
    ratingData.total !== officialRating
  ) {
    return {
      ok: false,
      reason: `本地 B50 (${ratingData.total}) 與公式 Rating (${officialRating}) 有差異，自動補齊完整成績`,
    };
  }
  return { ok: true, reason: '' };
}

function getCanonicalChartId(r) {
  if (!r) return '';
  if (r.songName === 'Link') {
    return `${r.songName}|${r.genre || ''}|${r.chartType}|${r.difficulty}`;
  }
  return `${r.songName}|${r.chartType}|${r.difficulty}`;
}

/**
 * 全量同步完整性保護：檢查各難度數量、舊譜面缺失率及官方 Rating 落差，
 * 避免頁面框架正常但內容殘缺（如 MASTER 35 → 1）時覆蓋完整舊快照。
 */
export function validateFullSyncSnapshot({
  oldRecords = [],
  newRecords = [],
  officialRating = null,
  newRatingTotal = null,
  recentPlayFetchFailed = false,
  ratingTargetFailed = false,
}) {
  const oldList = Array.isArray(oldRecords) ? oldRecords : [];
  const newList = Array.isArray(newRecords) ? newRecords : [];
  const oldDiffCounts = [0, 0, 0, 0, 0];
  const newDiffCounts = [0, 0, 0, 0, 0];
  const oldKeysByDiff = [new Set(), new Set(), new Set(), new Set(), new Set()];
  const newKeysByDiff = [new Set(), new Set(), new Set(), new Set(), new Set()];
  const oldAllKeys = new Set();
  const newAllKeys = new Set();

  for (const r of oldList) {
    if (!r) continue;
    const ck = getCanonicalChartId(r);
    oldAllKeys.add(ck);
    if (r.difficulty >= 0 && r.difficulty <= 4) {
      oldDiffCounts[r.difficulty]++;
      oldKeysByDiff[r.difficulty].add(ck);
    }
  }
  for (const r of newList) {
    if (!r) continue;
    const ck = getCanonicalChartId(r);
    newAllKeys.add(ck);
    if (r.difficulty >= 0 && r.difficulty <= 4) {
      newDiffCounts[r.difficulty]++;
      newKeysByDiff[r.difficulty].add(ck);
    }
  }

  const missingByDiff = [0, 0, 0, 0, 0];
  for (let d = 0; d < 5; d++) {
    for (const k of oldKeysByDiff[d]) {
      if (!newKeysByDiff[d].has(k)) missingByDiff[d]++;
    }
  }
  let missingTotal = 0;
  for (const k of oldAllKeys) {
    if (!newAllKeys.has(k)) missingTotal++;
  }

  if (!oldList.length) {
    return { ok: true, reason: '', details: [], missingTotal: 0, missingByDiff, oldDiffCounts, newDiffCounts, allowForceOverride: false };
  }

  const details = [];
  for (let d = 0; d < 5; d++) {
    const oldCnt = oldDiffCounts[d];
    const newCnt = newDiffCounts[d];
    const miss = missingByDiff[d];
    if (oldCnt > 0 && newCnt === 0) {
      details.push(`${DIFF_TEXT[d]} 舊快取有 ${oldCnt} 張，本次解析出 0 張（缺失 ${miss} 張）`);
    } else if (oldCnt >= 10 && miss >= Math.max(5, Math.ceil(oldCnt * 0.25))) {
      details.push(`${DIFF_TEXT[d]} 舊快取 ${oldCnt} 張驟降至 ${newCnt} 張（缺少 ${miss} 張舊譜面）`);
    } else if (oldCnt >= 5 && newCnt <= Math.floor(oldCnt * 0.4)) {
      details.push(`${DIFF_TEXT[d]} 舊快取 ${oldCnt} 張驟降至 ${newCnt} 張（缺少 ${miss} 張舊譜面）`);
    }
  }

  if (oldList.length >= 10 && missingTotal >= Math.max(5, Math.ceil(oldList.length * 0.25)) && !details.length) {
    details.push(`總譜面由 ${oldList.length} 張降至 ${newList.length} 張（缺少 ${missingTotal} 張舊譜面）`);
  }

  if ((recentPlayFetchFailed || ratingTargetFailed) && newList.length < oldList.length) {
    details.push(`部分輔助頁面讀取失敗，且總數由 ${oldList.length} 張減少至 ${newList.length} 張`);
  }

  if (
    typeof officialRating === 'number' &&
    officialRating > 0 &&
    typeof newRatingTotal === 'number' &&
    oldList.length >= 10 &&
    newList.length < oldList.length &&
    missingTotal >= 3 &&
    officialRating - newRatingTotal >= 300
  ) {
    details.push(`本次計算總分 (${newRatingTotal}) 遠低於公式 Rating (${officialRating})，且缺少 ${missingTotal} 張舊譜面`);
  }

  if (details.length > 0) {
    return {
      ok: false,
      reason: `全量同步保護：偵測到資料異常減少（${details.join('；')}），已保留完整舊快照。如屬刪曲或換版，請確認後選擇強制覆蓋。`,
      details,
      missingTotal,
      missingByDiff,
      oldDiffCounts,
      newDiffCounts,
      allowForceOverride: true,
    };
  }

  return {
    ok: true,
    reason: '',
    details: [],
    missingTotal,
    missingByDiff,
    oldDiffCounts,
    newDiffCounts,
    allowForceOverride: false,
  };
}
