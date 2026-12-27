import {
  ChartType,
  DIFF_COLORS,
  DIFF_KEYS,
  DIFF_TEXT,
  Difficulty,
  FETCH_DELAY_MS,
  FRIEND_LIST_PATH,
  LATEST_DB_VERSION,
  MUSIC_VERSION_PATH,
  PLAY_HISTORY_PATH,
  RATING_TARGET_PATH,
} from './constants.mjs';
import { getCacheEpoch, isCurrentCacheEpoch, loadCachedWithTTL, saveCachedWithTTL } from './storage.mjs';
import {
  getMinConstant,
  getSongKey,
  getText,
  normalizeSongName,
  parseMaimaiPlayDate,
  pickBetterDxScore,
  pickBetterFcap,
  pickBetterSync,
  sleep,
} from './utils.mjs';

let domParser = typeof DOMParser !== 'undefined' ? new DOMParser() : null;

export function parseHtmlDocument(html) {
  if (!domParser && typeof DOMParser !== 'undefined') {
    domParser = new DOMParser();
  }
  if (!domParser) {
    throw new Error('當前環境未提供 DOMParser');
  }
  return domParser.parseFromString(html, 'text/html');
}

export function isValidScoreListDoc(doc) {
  if (!doc || !doc.querySelector) return false;
  if (
    doc.querySelector('form[action*="submit"] input[name="segaId"]') ||
    doc.querySelector('.p_10.f_14.t_c a[href*="login"]')
  ) {
    return false;
  }
  const wrapper = doc.querySelector('.main_wrapper.t_c');
  if (!wrapper) return false;
  // 有效成績列表頁至少會有 genre 標題、曲目區塊或難度切換元素（空難度頁面仍會保留框架）
  const hasStructure = Boolean(
    wrapper.querySelector('.screw_block, .w_450.m_15.p_r.f_0, .music_name_block, .music_score_block, select[name="genre"], select[name="diff"], form[action*="search"]') ||
      doc.querySelector('select[name="genre"], select[name="diff"], a[href*="/maimai-mobile/record/musicGenre/"]')
  );
  return hasStructure;
}

export async function fetchPage(url) {
  const res = await fetch(url, { credentials: 'same-origin', redirect: 'error' }).catch((err) => {
    throw new Error(`無法載入 ${url}（可能登入已過期或網絡異常）：${err.message}`);
  });
  if (!res.ok) {
    throw new Error(`載入 ${url} 失敗 (HTTP ${res.status})`);
  }
  const html = await res.text();
  const doc = parseHtmlDocument(html);
  if (
    doc.querySelector('form[action*="submit"] input[name="segaId"]') ||
    doc.querySelector('.p_10.f_14.t_c a[href*="login"]')
  ) {
    throw new Error('登入狀態已失效，請重新登入 maimai DX NET 後再試。');
  }
  if (doc.querySelector('.container_red .p_10.f_14.t_c, .err_block, #maintenance')) {
    throw new Error(`載入 ${url} 失敗：官網回傳錯誤或維護頁面。`);
  }
  return doc;
}

export function extractChartType(row) {
  if (row.id) {
    return row.id.includes('sta_') ? ChartType.STANDARD : ChartType.DX;
  }
  if (row.querySelector('.playlog_music_kind_icon_utage')) {
    return ChartType.UTAGE;
  }
  const img =
    row.querySelector('.playlog_music_kind_icon') ||
    row.querySelector('.music_kind_icon') ||
    row.querySelector('.f_l.h_20') ||
    row.querySelector('img:nth-child(2)');
  if (!img || !img.getAttribute('src')) return ChartType.DX;
  return img.getAttribute('src').includes('_standard') ? ChartType.STANDARD : ChartType.DX;
}

export function extractDifficultyByName(name) {
  const idx = DIFF_TEXT.indexOf(String(name || '').toUpperCase());
  return idx < 0 ? Difficulty.ReMASTER : idx;
}

export function extractChartDifficulty(row) {
  const target = row.classList.contains('pointer') ? row : row.querySelector('.pointer') || row;
  const m = (target.className || '').match(/music_([a-z]+)_score_back/);
  return m ? extractDifficultyByName(m[1]) : Difficulty.MASTER;
}

export function extractSongNameFromListRow(row) {
  const playElem = row.querySelector('.basic_block.break');
  if (playElem && playElem.childNodes.length) {
    return normalizeSongName(playElem.childNodes[playElem.childNodes.length - 1].nodeValue || '').trim();
  }
  const nameElem = row.querySelector('.music_name_block');
  return normalizeSongName(getText(nameElem));
}

export function extractListApFc(row) {
  const container = row.children[0];
  if (!container) return null;
  const imgs = container.querySelectorAll('img.f_r');
  if (imgs.length < 2) return null;
  const img = imgs[imgs.length - 2];
  const src = (img.getAttribute('src') || '').replace(/\?ver=.*$/, '');
  const status = src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.'));
  if (!status || status === 'back') return null;
  return status.replace('ap', 'AP').replace('p', '+').toUpperCase();
}

export function extractListSync(row) {
  const container = row.children[0];
  if (!container) return null;
  const imgs = container.querySelectorAll('img.f_r');
  if (imgs.length < 3) return null;
  const img = imgs[imgs.length - 3];
  const src = (img.getAttribute('src') || '').replace(/\?ver=.*$/, '');
  const status = src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.'));
  if (!status || status === 'back') return null;
  return status.toUpperCase().replace('P', '+').replace('FDX', 'FSD');
}

export function extractDxScore(row) {
  const blocks = row.querySelectorAll('.music_score_block');
  if (blocks.length !== 2) return null;
  const nodes = blocks[1].childNodes;
  const textNode = nodes[nodes.length - 1];
  if (!textNode || textNode.nodeType !== 3) return null;
  const segs = textNode.nodeValue.split('/').map((s) => s.replace(/,/g, '').trim());
  if (segs.length !== 2) return null;
  const player = parseInt(segs[0], 10);
  const max = parseInt(segs[1], 10);
  if (Number.isNaN(player) || Number.isNaN(max) || max <= 0) return null;
  return { player, max, ratio: player / max };
}

function isInsideFriendCard(el) {
  if (!el) return false;
  if (typeof el.closest === 'function') {
    if (el.closest('.friend_block, .friend_vs_friend_block, .w_450.m_15.p_3.f_0')) return true;
  }
  let cur = el.parentElement;
  let depth = 0;
  while (cur && depth < 5) {
    if (typeof cur.querySelector === 'function') {
      if (cur.querySelector('img.friend_favorite_icon')) return true;
      if (cur.querySelector('input[name="idx"]') && cur.querySelector('.friend_comment_block, .comment_block')) {
        return true;
      }
    }
    cur = cur.parentElement;
    depth++;
  }
  return false;
}

export function extractProfileFromDoc(doc, currentPath = '') {
  if (!doc || !doc.querySelector) return { playerName: null, officialRating: null };
  // 好友清單／好友詳情／對戰頁的 .name_block 屬於好友而非本人，禁止用於識別自己帳號
  if (typeof currentPath === 'string' && currentPath.startsWith('/maimai-mobile/friend/')) {
    return { playerName: null, officialRating: null };
  }
  let nameEl = null;
  let ratingEl = null;
  if (typeof doc.querySelectorAll === 'function') {
    const names = Array.from(doc.querySelectorAll('.name_block'));
    if (names.length > 0) {
      nameEl = names.find((el) => !isInsideFriendCard(el)) || null;
    } else {
      const single = doc.querySelector('.name_block');
      nameEl = single && !isInsideFriendCard(single) ? single : null;
    }
    const ratings = Array.from(doc.querySelectorAll('.rating_block'));
    if (ratings.length > 0) {
      ratingEl = ratings.find((el) => !isInsideFriendCard(el)) || null;
    } else {
      const singleR = doc.querySelector('.rating_block');
      ratingEl = singleR && !isInsideFriendCard(singleR) ? singleR : null;
    }
  } else {
    const single = doc.querySelector('.name_block');
    nameEl = single && !isInsideFriendCard(single) ? single : null;
    const singleR = doc.querySelector('.rating_block');
    ratingEl = singleR && !isInsideFriendCard(singleR) ? singleR : null;
  }
  const playerName = getText(nameEl) || null;
  const ratingTxt = getText(ratingEl);
  const officialRating = ratingTxt ? parseInt(ratingTxt.replace(/[^\d]/g, ''), 10) : null;
  return {
    playerName,
    officialRating: Number.isNaN(officialRating) ? null : officialRating,
  };
}

export function readVersionFromDoc(doc) {
  if (!doc || !doc.querySelector) return null;
  const opt = doc.querySelector('select[name=version] option:last-of-type');
  if (opt) {
    const v = parseInt(opt.value, 10);
    if (!Number.isNaN(v)) return v;
  }
  return null;
}

export async function detectGameVersion(currentDoc = typeof document !== 'undefined' ? document : null) {
  const startEpoch = getCacheEpoch();
  const cached = loadCachedWithTTL('game_ver');
  if (cached && cached.fresh && Number.isInteger(cached.data)) {
    return cached.data;
  }
  let ver = readVersionFromDoc(currentDoc);
  if (ver === null) {
    const doc = await fetchPage(MUSIC_VERSION_PATH);
    ver = readVersionFromDoc(doc);
  }
  if (ver !== null) {
    if (isCurrentCacheEpoch(startEpoch)) saveCachedWithTTL('game_ver', ver, undefined, startEpoch);
    return ver;
  }
  return cached ? cached.data : LATEST_DB_VERSION;
}

const AP_FC_MAP = { fc: 'FC', fcplus: 'FC+', ap: 'AP', applus: 'AP+' };
const PLAYLOG_SYNC_MAP = {
  sync: 'SYNC',
  fs: 'FS',
  fsplus: 'FS+',
  fsd: 'FSD',
  fsdplus: 'FSD+',
  fdx: 'FSD',
  fdxplus: 'FSD+',
};

const genreByIdxCache = new Map();

export function clearScraperCaches() {
  genreByIdxCache.clear();
}

export async function fetchSongGenreByIdx(idx) {
  if (genreByIdxCache.has(idx)) return genreByIdxCache.get(idx);
  const startEpoch = getCacheEpoch();
  await sleep(FETCH_DELAY_MS);
  const doc = await fetchPage(`/maimai-mobile/record/musicDetail/?idx=${encodeURIComponent(idx)}`);
  const genre = getText(doc.querySelector('.t_r.blue'));
  if (isCurrentCacheEpoch(startEpoch)) genreByIdxCache.set(idx, genre);
  return genre;
}

export function extractPlaylogDxScore(row) {
  const block = row.querySelector('.playlog_result_innerblock .playlog_score_block');
  if (!block) return null;
  // 唔修改原頁面 DOM（唔 remove .w_80），直接以正則抽取 N,NNN / M,MMM
  const txt = block.textContent || '';
  const m = txt.match(/(\d[\d,]*)\s*\/\s*(\d[\d,]*)/);
  if (!m) return null;
  const player = parseInt(m[1].replace(/,/g, ''), 10);
  const max = parseInt(m[2].replace(/,/g, ''), 10);
  if (Number.isNaN(player) || Number.isNaN(max) || max <= 0) return null;
  return { player, max, ratio: player / max };
}

export function extractPlaylogDateStr(row) {
  const sub = row.querySelector('.sub_title');
  if (!sub) return '';
  const txt = sub.children && sub.children[1] ? getText(sub.children[1]) : getText(sub);
  const m = txt.match(/\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/);
  return m ? m[0].replace(/\s+/g, ' ') : '';
}

// 方案 A：完整解析 /maimai-mobile/record/ 最近 50 場（包含時間戳、SYNC、DX Score、New Record 標記）
export function parsePlaylogRowsFromDoc(doc, gameVer) {
  if (!doc || !doc.querySelectorAll) return [];
  const rows = Array.from(doc.querySelectorAll('.main_wrapper .p_10.t_l.f_0.v_b'));
  const playlogs = [];
  const dupCounter = new Map();

  for (const row of rows) {
    const titleEl = row.querySelector('.m_5.p_5.f_13');
    if (!titleEl) continue;
    const textNode = Array.from(titleEl.childNodes)
      .reverse()
      .find((n) => n.nodeType === 3);
    const songName = normalizeSongName(
      (textNode ? textNode.textContent : '').replace(/^[\n\t]+|[\n\t]+$/g, '')
    ).trim();
    if (!songName) continue;

    const chartType = extractChartType(row);
    const imgEl = row.querySelector('.music_img');
    const imgSrc = imgEl ? imgEl.getAttribute('src') || '' : '';
    const genre =
      songName === 'Link' ? (imgSrc.includes('e90f79d9dcff84df') ? 'niconico' : 'maimai') : '';

    const bodyClass = row.children[1] ? row.children[1].className || '' : '';
    const diffName = bodyClass.substring(bodyClass.indexOf('_') + 1, bodyClass.lastIndexOf('_'));
    const difficulty = extractDifficultyByName(diffName);
    if (difficulty === Difficulty.UTAGE || chartType === ChartType.UTAGE) continue;

    const achvEl = row.querySelector('.playlog_achievement_txt');
    const achievement = achvEl ? parseFloat(getText(achvEl)) : 0;
    if (!achievement) continue;

    const isNewRecord = Boolean(
      row.querySelector('.playlog_achievement_label_block + img.playlog_achievement_newrecord')
    );

    const stampImgs = row.querySelectorAll('.playlog_result_innerblock > img');
    let fcap = null;
    if (stampImgs[0]) {
      const s = (stampImgs[0].getAttribute('src') || '').replace(/\?ver=.*$/, '');
      const keyName = s.substring(s.lastIndexOf('/') + 1, s.lastIndexOf('.')).toLowerCase();
      fcap = AP_FC_MAP[keyName] || null;
    }
    let sync = null;
    if (stampImgs[1]) {
      const s2 = (stampImgs[1].getAttribute('src') || '').replace(/\?ver=.*$/, '');
      const syncKey = s2.substring(s2.lastIndexOf('/') + 1, s2.lastIndexOf('.')).toLowerCase();
      sync = PLAYLOG_SYNC_MAP[syncKey] || null;
    }

    const dxscore = extractPlaylogDxScore(row);
    const playDateStr = extractPlaylogDateStr(row);
    const playTs = parseMaimaiPlayDate(playDateStr);
    const key = getSongKey(songName, genre, chartType, difficulty);
    const baseFp = `${playDateStr}|${key}|${achievement.toFixed(4)}|${dxscore ? dxscore.player : ''}`;
    const occ = (dupCounter.get(baseFp) || 0) + 1;
    dupCounter.set(baseFp, occ);
    const fingerprint = occ > 1 ? `${baseFp}#${occ}` : baseFp;

    playlogs.push({
      key,
      songName,
      genre,
      difficulty,
      chartType,
      achievement,
      isNewRecord,
      fcap,
      sync,
      dxscore,
      playDateStr,
      playTs,
      fingerprint,
      fallbackLevel: getMinConstant(gameVer, ''),
      imgUrl: imgSrc && (imgSrc.startsWith('https://') || imgSrc.startsWith('/maimai-mobile/')) ? imgSrc : null,
    });
  }
  return playlogs;
}

export async function fetchRecentPlays(gameVer, visitedKeys, preloadedDoc = null) {
  const doc = preloadedDoc || (await fetchPage(PLAY_HISTORY_PATH));
  const playlogs = parsePlaylogRowsFromDoc(doc, gameVer);
  const records = [];
  const byKey = new Map();
  for (const p of playlogs) {
    if (!p.isNewRecord) continue;
    if (byKey.has(p.key)) {
      const existing = byKey.get(p.key);
      if (p.achievement > existing.achievement) existing.achievement = p.achievement;
      existing.fcap = pickBetterFcap(existing.fcap, p.fcap);
      existing.sync = pickBetterSync(existing.sync, p.sync);
      existing.dxscore = pickBetterDxScore(existing.dxscore, p.dxscore);
      if (!existing.genre && p.genre) existing.genre = p.genre;
      if (!existing.imgUrl && p.imgUrl) existing.imgUrl = p.imgUrl;
      continue;
    }
    if (visitedKeys && visitedKeys.has(p.key)) continue;
    if (visitedKeys) visitedKeys.add(p.key);
    const rec = {
      _key: p.key,
      songName: p.songName,
      genre: p.genre,
      difficulty: p.difficulty,
      chartType: p.chartType,
      achievement: p.achievement,
      fcap: p.fcap,
      sync: p.sync,
      dxscore: p.dxscore,
      fallbackLevel: p.fallbackLevel,
      source: 'recent',
      fcapUnknown: false,
      imgUrl: p.imgUrl,
    };
    byKey.set(p.key, rec);
    records.push(rec);
  }
  // 再掃一次同一頁 playlogs，避免其中一場取得更高 AP/FC/SYNC/DX Score 但未標記 New Record
  for (const p of playlogs) {
    const existing = byKey.get(p.key);
    if (!existing) continue;
    if (p.achievement > existing.achievement) existing.achievement = p.achievement;
    existing.fcap = pickBetterFcap(existing.fcap, p.fcap);
    existing.sync = pickBetterSync(existing.sync, p.sync);
    existing.dxscore = pickBetterDxScore(existing.dxscore, p.dxscore);
    if (!existing.genre && p.genre) existing.genre = p.genre;
    if (!existing.imgUrl && p.imgUrl) existing.imgUrl = p.imgUrl;
  }
  return { records, playlogs };
}

export function parseDifficultyScoresFromDoc(doc, difficulty, gameVer, visitedKeys = null, backfillMap = null) {
  if (!doc || !doc.querySelectorAll) return [];
  const rows = Array.from(doc.querySelectorAll('.main_wrapper.t_c .m_15'));
  const records = [];
  let currentGenre = '';
  for (const row of rows) {
    if (row.classList.contains('screw_block')) {
      currentGenre = getText(row);
      continue;
    }
    if (
      !row.classList.contains('w_450') ||
      !row.classList.contains('m_15') ||
      !row.classList.contains('p_r') ||
      !row.classList.contains('f_0')
    ) {
      continue;
    }
    const scoreBlocks = row.querySelectorAll('.music_score_block');
    const achievement = scoreBlocks[0] ? parseFloat(getText(scoreBlocks[0])) : 0;
    if (!achievement) continue;

    const songName = extractSongNameFromListRow(row);
    const chartType = extractChartType(row);
    const lvText = getText(row.querySelector('.music_lv_block'));
    const idxInput = row.querySelector('input[name="idx"]');
    const idx = idxInput ? idxInput.value || null : null;
    const key = getSongKey(songName, currentGenre, chartType, difficulty);
    if (visitedKeys && visitedKeys.has(key)) {
      const existing = backfillMap ? backfillMap.get(key) : null;
      if (existing) {
        if (!existing.idx && idx) existing.idx = idx;
        if (!existing.genre && currentGenre) existing.genre = currentGenre;
        if (achievement > (existing.achievement || 0)) existing.achievement = achievement;
        const incFcap = extractListApFc(row);
        const nextFcap = pickBetterFcap(existing.fcap, incFcap);
        if (nextFcap !== existing.fcap) existing.fcap = nextFcap;
        const incSync = extractListSync(row);
        const nextSync = pickBetterSync(existing.sync, incSync);
        if (nextSync !== existing.sync) existing.sync = nextSync;
        const incDx = extractDxScore(row);
        const nextDx = pickBetterDxScore(existing.dxscore, incDx);
        if (nextDx !== existing.dxscore) existing.dxscore = nextDx;
        if (!existing.officialLvText && lvText) existing.officialLvText = lvText;
        if (lvText && (!existing.fallbackLevel || existing.fallbackLevel <= 1)) {
          existing.fallbackLevel = getMinConstant(gameVer, lvText);
        }
        if (existing.fcapUnknown) existing.fcapUnknown = false;
      }
      continue;
    }
    if (visitedKeys) visitedKeys.add(key);

    records.push({
      _key: key,
      songName,
      genre: currentGenre,
      difficulty,
      chartType,
      achievement,
      fcap: extractListApFc(row),
      sync: extractListSync(row),
      dxscore: extractDxScore(row),
      idx,
      fallbackLevel: getMinConstant(gameVer, lvText),
      officialLvText: lvText,
      source: 'scoreList',
      fcapUnknown: false,
    });
  }
  return records;
}

export async function fetchDifficultyScores(difficulty, url, gameVer, visitedKeys, backfillMap = null, preloadedDoc = null) {
  const doc = preloadedDoc || (await fetchPage(url));
  if (!isValidScoreListDoc(doc)) {
    throw new Error(`難度頁面結構異常（${DIFF_TEXT[difficulty] || difficulty}），已保留原有成績避免覆蓋。`);
  }
  return parseDifficultyScoresFromDoc(doc, difficulty, gameVer, visitedKeys, backfillMap);
}

export async function parseRatingTargetFromDoc(
  doc,
  gameVer,
  visitedKeys = null,
  backfillMap = null,
  fetchGenreFn = fetchSongGenreByIdx
) {
  if (!doc || !doc.querySelectorAll) return [];
  const rows = Array.from(doc.querySelectorAll('.main_wrapper.t_c .m_15'));
  const records = [];
  for (const row of rows) {
    const form = row.getElementsByTagName('form')[0];
    const idx = form && form.elements.namedItem('idx') ? form.elements.namedItem('idx').value : null;
    if (!idx) continue;

    const songName = extractSongNameFromListRow(row);
    const genre = songName === 'Link' && fetchGenreFn ? await fetchGenreFn(idx) : '';
    const difficulty = extractChartDifficulty(row);
    const chartType = extractChartType(row);
    const key = getSongKey(songName, genre, chartType, difficulty);
    if (visitedKeys && visitedKeys.has(key)) {
      const existing = backfillMap ? backfillMap.get(key) : null;
      if (existing && !existing.idx && idx) existing.idx = idx;
      continue;
    }
    if (visitedKeys) visitedKeys.add(key);

    const scoreBlocks = row.querySelectorAll('.music_score_block');
    const achievement = scoreBlocks[0] ? parseFloat(getText(scoreBlocks[0])) : 0;
    if (!achievement) continue;
    const lvText = getText(row.querySelector('.music_lv_block'));

    records.push({
      _key: key,
      songName,
      genre,
      difficulty,
      chartType,
      achievement,
      fcap: null,
      sync: null,
      dxscore: null,
      idx,
      fallbackLevel: getMinConstant(gameVer, lvText),
      officialLvText: lvText,
      source: 'ratingTarget',
      fcapUnknown: true,
    });
  }
  return records;
}

export async function fetchRatingTargetFallback(gameVer, visitedKeys, backfillMap = null, currentDoc = null) {
  const doc = currentDoc || (await fetchPage(RATING_TARGET_PATH));
  return parseRatingTargetFromDoc(doc, gameVer, visitedKeys, backfillMap);
}

export function parseMusicDetailPlayCounts(doc) {
  const result = {};
  if (!doc) return result;
  for (let diffIdx = 0; diffIdx < DIFF_KEYS.length; diffIdx++) {
    const diffKey = DIFF_KEYS[diffIdx];
    const block =
      (doc.getElementById && doc.getElementById(diffKey)) ||
      (doc.querySelector && doc.querySelector(`.music_${diffKey}_score_back`));
    if (!block) continue;
    let pc = null;
    let last = '';
    block.querySelectorAll('tr').forEach((tr) => {
      const tds = tr.querySelectorAll('td');
      if (tds.length < 2) return;
      const label = (tds[0].textContent || '').toLowerCase().replace(/[\s:\uff1a]/g, '');
      const val = (tds[1].textContent || '').trim();
      if (/playcount|プレイ回数/.test(label)) {
        const parsed = parseInt(val.replace(/\D/g, ''), 10);
        if (!Number.isNaN(parsed)) pc = parsed;
      } else if (/lastplayed|最終プレイ/.test(label)) {
        last = val;
      }
    });
    if (pc !== null) {
      result[diffIdx] = [pc, last];
    }
  }
  return result;
}

export function extractMusicDetailIdentity(doc) {
  if (!doc || !doc.querySelector) return null;
  if (doc.querySelectorAll('.music_utage_btn').length > 0) return null;
  const songName = normalizeSongName(getText(doc.querySelector('.m_5.f_15.break')));
  if (!songName) return null;
  const genre = getText(doc.querySelector('.t_r.blue'));
  const chartType = extractChartType(doc.body || doc);
  if (chartType === ChartType.UTAGE) return null;
  return { songName, genre, chartType };
}

// =========================================================================
// 好友 B50 擷取
// =========================================================================

export function extractFriendApFc(row) {
  const img = row.querySelector('tr:last-child td:last-child img:nth-child(2)');
  if (!img) return null;
  const src = (img.getAttribute('src') || '').replace(/\?ver=.*$/, '');
  const status = src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.'));
  if (!status || status === 'back') return null;
  return status.replace('ap', 'AP').replace('p', '+').toUpperCase();
}

export function extractFriendSync(row) {
  const img = row.querySelector('tr:last-child td:last-child img:first-child');
  if (!img) return null;
  const src = (img.getAttribute('src') || '').replace(/\?ver=.*$/, '');
  const status = src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.'));
  if (!status || status === 'back') return null;
  return status.toUpperCase().replace('P', '+').replace('FDX', 'FSD');
}

export function parseFavoriteFriendsFromDoc(doc) {
  const friends = [];
  if (!doc || !doc.querySelectorAll) return friends;
  const seen = new Set();
  const icons = Array.from(doc.querySelectorAll('img.friend_favorite_icon'));
  for (const icon of icons) {
    const card = icon.parentElement;
    if (!card) continue;
    const idxEl = card.querySelector('[name=idx]');
    const idx = idxEl ? idxEl.value : '';
    if (!idx || seen.has(idx)) continue;
    seen.add(idx);
    const name = getText(card.querySelector('.name_block')) || `好友 ${idx.slice(0, 6)}`;
    const ratingTxt = getText(card.querySelector('.rating_block'));
    const ratingNum = ratingTxt ? parseInt(ratingTxt.replace(/[^\d]/g, ''), 10) : null;
    friends.push({
      idx,
      name,
      officialRating: Number.isNaN(ratingNum) ? null : ratingNum,
    });
  }
  return friends;
}

export async function fetchFavoriteFriends(currentPath = '', currentDoc = null) {
  if (currentPath === FRIEND_LIST_PATH && currentDoc) {
    return parseFavoriteFriendsFromDoc(currentDoc);
  }
  const doc = await fetchPage(FRIEND_LIST_PATH);
  return parseFavoriteFriendsFromDoc(doc);
}

export async function fetchFriendDifficultyScores(friendIdx, difficulty, baseUrl, gameVer, visitedKeys) {
  const url = baseUrl + encodeURIComponent(friendIdx);
  const doc = await fetchPage(url);
  const rows = Array.from(doc.querySelectorAll('.main_wrapper.t_c .m_15'));
  const records = [];
  let currentGenre = '';
  for (const row of rows) {
    if (row.classList.contains('screw_block')) {
      currentGenre = getText(row);
      continue;
    }
    if (
      !row.classList.contains('w_450') ||
      !row.classList.contains('m_15') ||
      !row.classList.contains('p_3') ||
      !row.classList.contains('f_0')
    ) {
      continue;
    }
    const achTd = row.querySelector('td.w_120.f_b:last-child');
    const achTxt = getText(achTd);
    if (!achTxt || achTxt === '0' || achTxt.includes('―')) continue;
    const achievement = parseFloat(achTxt);
    if (!achievement) continue;

    const songName = extractSongNameFromListRow(row);
    const chartType = extractChartType(row);
    const lvText = getText(row.querySelector('.music_lv_block'));
    const key = getSongKey(songName, currentGenre, chartType, difficulty);
    if (visitedKeys.has(key)) continue;
    visitedKeys.add(key);

    records.push({
      _key: key,
      songName,
      genre: currentGenre,
      difficulty,
      chartType,
      achievement,
      fcap: extractFriendApFc(row),
      sync: extractFriendSync(row),
      dxscore: null,
      fallbackLevel: getMinConstant(gameVer, lvText),
      officialLvText: lvText,
      source: 'friendVs',
      fcapUnknown: false,
    });
  }
  return records;
}

// =========================================================================
// 頁面 LEVEL 方塊自動改顯示譜面定數（例如 14 → 14.1 / 13+ → 13.8）
// =========================================================================

export function formatConstantLabel(rawLv, gameVer, officialText) {
  if (typeof rawLv === 'number' && rawLv !== 0) {
    return {
      text: Math.abs(rawLv).toFixed(1) + (rawLv < 0 ? '~' : ''),
      estimated: rawLv < 0,
    };
  }
  const est = getMinConstant(gameVer, officialText);
  return { text: `${est.toFixed(1)}~`, estimated: true };
}

function applyLevelReplacement(el, label, estimated) {
  if (!el) return;
  if (!el.dataset.maiOrigLv) {
    el.dataset.maiOrigLv = (el.textContent || '').trim();
    el.dataset.maiOrigStyle = el.getAttribute('style') || '';
  }
  el.textContent = label;
  el.title = `原顯示等級：${el.dataset.maiOrigLv}${estimated ? '（暫為估算定數）' : '（精確定數）'}`;
  el.style.whiteSpace = 'nowrap';
  el.style.letterSpacing = '-0.4px';
  el.style.fontSize = el.classList.contains('music_lv_block') ? '12.5px' : '0.9em';
  if (estimated) {
    el.style.color = '#b45309';
  }
}

function findPlaylogLevelEl(row) {
  const direct = row.querySelector(
    '.music_lv_block, .playlog_lv_block, .playlog_level_block, .music_lv_back, [class*="level_txt"], [class*="lv_txt"]'
  );
  if (direct) return direct;

  const allEls = Array.from(row.querySelectorAll('div, span'));
  for (const el of allEls) {
    if (el.children.length === 0 && (el.textContent || '').trim().toUpperCase() === 'LEVEL') {
      const next = el.nextElementSibling;
      if (next && /^(?:1[0-5]|[1-9])\+?$/.test((next.textContent || '').trim())) {
        return next;
      }
      const parent = el.parentElement;
      if (parent) {
        const val = Array.from(parent.querySelectorAll('div, span')).find(
          (c) =>
            c !== el &&
            c.children.length === 0 &&
            /^(?:1[0-5]|[1-9])\+?$/.test((c.textContent || '').trim())
        );
        if (val) return val;
      }
    }
  }

  for (const el of allEls) {
    if (el.children.length > 0) continue;
    if (
      el.closest(
        '.basic_block, .playlog_achievement_txt, .playlog_score_block, .sub_title, .playlog_result_innerblock'
      )
    ) {
      continue;
    }
    const txt = (el.textContent || '').trim();
    if (/^(?:1[0-5]|[1-9])\+?$/.test(txt)) return el;
  }
  return null;
}

export function restorePageLevels(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return;
  doc.querySelectorAll('[data-mai-orig-lv]').forEach((el) => {
    el.textContent = el.dataset.maiOrigLv;
    const origStyle = el.dataset.maiOrigStyle || '';
    if (origStyle) el.setAttribute('style', origStyle);
    else el.removeAttribute('style');
    delete el.dataset.maiOrigLv;
    delete el.dataset.maiOrigStyle;
  });
  doc.querySelectorAll('.mai-b50-injected-lv').forEach((el) => el.remove());
}

export function replacePageLevelsWithConstants(
  db,
  gameVer,
  doc = typeof document !== 'undefined' ? document : null,
  curPath = typeof location !== 'undefined' ? location.pathname : '',
  curSearch = typeof location !== 'undefined' ? location.search : ''
) {
  if (!db || !doc) return;

  if (curPath === PLAY_HISTORY_PATH) {
    const rows = Array.from(doc.querySelectorAll('.main_wrapper .p_10.t_l.f_0.v_b'));
    for (const row of rows) {
      const titleEl = row.querySelector('.m_5.p_5.f_13');
      if (!titleEl) continue;
      const textNode = Array.from(titleEl.childNodes)
        .reverse()
        .find((n) => n.nodeType === 3);
      const songName = normalizeSongName(
        (textNode ? textNode.textContent : '').replace(/^[\n\t]+|[\n\t]+$/g, '')
      ).trim();
      if (!songName) continue;
      const chartType = extractChartType(row);
      if (chartType === ChartType.UTAGE) continue;

      const imgEl = row.querySelector('.music_img');
      const imgSrc = imgEl ? imgEl.getAttribute('src') || '' : '';
      const genre =
        songName === 'Link' ? (imgSrc.includes('e90f79d9dcff84df') ? 'niconico' : 'maimai') : '';
      const bodyClass = row.children[1] ? row.children[1].className || '' : '';
      const diffName = bodyClass.substring(bodyClass.indexOf('_') + 1, bodyClass.lastIndexOf('_'));
      const diff = extractDifficultyByName(diffName);
      if (diff === Difficulty.UTAGE) continue;

      const props = db.getSongProperties(songName, genre, chartType);
      const rawLv = props && typeof props.lv[diff] === 'number' ? props.lv[diff] : 0;
      const lvEl = findPlaylogLevelEl(row);
      if (lvEl) {
        const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
        const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
        applyLevelReplacement(lvEl, text, estimated);
      } else if (rawLv !== 0 && !titleEl.querySelector('.mai-b50-injected-lv')) {
        const badge = doc.createElement('span');
        badge.className = 'mai-b50-injected-lv f_r';
        badge.style.cssText = `color:${DIFF_COLORS[diff]};font-weight:800;margin-left:6px;`;
        badge.textContent = formatConstantLabel(rawLv, gameVer, '').text;
        titleEl.appendChild(badge);
      }
    }
    return;
  }

  if (curPath.startsWith('/maimai-mobile/record/playlogDetail/')) {
    const diffImg = doc.querySelector('.playlog_top_container img.playlog_diff');
    if (!diffImg) return;
    const src = diffImg.getAttribute('src') || '';
    const diff = extractDifficultyByName(src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.')));
    if (diff === Difficulty.UTAGE) return;
    const chartType = extractChartType(doc.body);
    if (chartType === ChartType.UTAGE) return;
    const songName = extractSongNameFromListRow(doc.body);
    const songImg = doc.querySelector('img.music_img');
    const imgSrc = songImg ? songImg.getAttribute('src') || '' : '';
    const genre =
      songName === 'Link' ? (imgSrc.includes('e90f79d9dcff84df') ? 'niconico' : 'maimai') : '';
    const props = db.getSongProperties(songName, genre, chartType);
    const rawLv = props && typeof props.lv[diff] === 'number' ? props.lv[diff] : 0;
    const lvEl = findPlaylogLevelEl(doc.body);
    if (lvEl) {
      const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
      const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
      applyLevelReplacement(lvEl, text, estimated);
    } else if (rawLv !== 0) {
      const titleEl = doc.querySelector('.basic_block.break');
      if (titleEl && !titleEl.querySelector('.mai-b50-injected-lv')) {
        const badge = doc.createElement('div');
        badge.className = 'mai-b50-injected-lv f_r';
        badge.style.cssText = `color:${DIFF_COLORS[diff]};font-weight:800;`;
        badge.textContent = formatConstantLabel(rawLv, gameVer, '').text;
        titleEl.appendChild(badge);
      }
    }
    return;
  }

  if (curPath.startsWith('/maimai-mobile/record/musicDetail/')) {
    if (doc.querySelectorAll('.music_utage_btn').length > 0) return;
    const songName = normalizeSongName(getText(doc.querySelector('.m_5.f_15.break')));
    const genre = getText(doc.querySelector('.t_r.blue'));
    const chartType = extractChartType(doc.body);
    const props = db.getSongProperties(songName, genre, chartType);

    Array.from(doc.querySelectorAll('.music_detail_table tr')).forEach((row, idx) => {
      const lvEl = row.querySelector('.music_lv_back');
      if (!lvEl) return;
      const rawLv = props && typeof props.lv[idx] === 'number' ? props.lv[idx] : 0;
      const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
      const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
      applyLevelReplacement(lvEl, text, estimated);
    });
    ['basic', 'advanced', 'expert', 'master', 'remaster'].forEach((id, idx) => {
      const lvEl = doc.querySelector(`#${id} .music_lv_back`);
      if (!lvEl) return;
      const rawLv = props && typeof props.lv[idx] === 'number' ? props.lv[idx] : 0;
      const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
      const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
      applyLevelReplacement(lvEl, text, estimated);
    });
    return;
  }

  if (
    curPath.startsWith('/maimai-mobile/record/music') ||
    curPath === RATING_TARGET_PATH ||
    curPath.startsWith('/maimai-mobile/friend/friendGenreVs/battleStart/') ||
    curPath.startsWith('/maimai-mobile/friend/friendLevelVs/battleStart/')
  ) {
    const urlDiffParam = parseInt(new URLSearchParams(curSearch).get('diff') || '', 10);
    const rows = Array.from(doc.querySelectorAll('.main_wrapper.t_c .m_15'));
    let currentGenre = '';
    for (const row of rows) {
      if (row.classList.contains('screw_block')) {
        currentGenre = getText(row);
        continue;
      }
      const lvEl = row.querySelector('.music_lv_block');
      if (!lvEl) continue;
      const nameEl = row.querySelector('.music_name_block');
      if (!nameEl) continue;
      const songName = normalizeSongName(getText(nameEl));
      const chartType = extractChartType(row);
      if (chartType === ChartType.UTAGE) continue;

      let diff = !Number.isNaN(urlDiffParam) && urlDiffParam >= 0 && urlDiffParam <= 4 ? urlDiffParam : null;
      if (diff === null) {
        const target = row.classList.contains('pointer') ? row : row.querySelector('.pointer') || row;
        const m = (target.className || '').match(/music_([a-z]+)_score_back/);
        diff = m ? extractDifficultyByName(m[1]) : Difficulty.MASTER;
      }
      if (diff === Difficulty.UTAGE) continue;

      const props = db.getSongProperties(songName, currentGenre, chartType);
      const rawLv = props && typeof props.lv[diff] === 'number' ? props.lv[diff] : 0;
      const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
      const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
      applyLevelReplacement(lvEl, text, estimated);
    }
  }
}
