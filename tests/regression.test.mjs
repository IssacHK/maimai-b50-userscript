import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { CLEAR_GEN_KEY, ChartType, Difficulty, PC_CACHE_TTL_MS, STORAGE_PREFIX } from '../src/constants.mjs';
import {
  clearCoverCache,
  createCoverLoadSession,
  loadCoverFast,
  loadImagesPool,
  prewarmB50CoversIdle,
} from '../src/cover-cache.mjs';
import { SongDatabase, fetchArcadesFast, fetchDxrMetaFast, loadSongDatabase } from '../src/db.mjs';
import { mergePlaylogsIntoState, validateFullSyncSnapshot, verifyDeltaConsistency } from '../src/delta-sync.mjs';
import { analyzeRating } from '../src/rating.mjs';
import {
  clearScraperCaches,
  detectGameVersion,
  extractProfileFromDoc,
  fetchDifficultyScores,
  fetchRecentPlays,
  fetchSongGenreByIdx,
  isValidScoreListDoc,
  parseDifficultyScoresFromDoc,
} from '../src/scraper.mjs';
import {
  bumpCacheEpoch,
  getCacheEpoch,
  getScopedStorageKey,
  lsGet,
  lsRemoveByPrefix,
  lsSet,
  migrateLegacyUnscopedPlayerData,
  readPersistedClearGen,
  saveCachedWithTTL,
  trySaveBootMeta,
} from '../src/storage.mjs';
import {
  buildPlayerScopeKey,
  computePlayCountsCacheExpireAt,
  copyTextWithFallback,
  filterCoverUrls,
  getSongKey,
  parseMaimaiPlayDate,
  pruneExpiredPlayCounts,
} from '../src/utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeMemoryLocalStorage({ failOnWrite = false, failKeys = null } = {}) {
  const map = new Map();
  return {
    _map: map,
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      if (failOnWrite || (failKeys && failKeys.has(k))) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

function makeFakeIndexedDb() {
  const storeMap = new Map();
  const makeReq = (executor) => {
    const req = { result: undefined, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
    queueMicrotask(() => executor(req));
    return req;
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => ({}),
    transaction() {
      const tx = {
        oncomplete: null,
        onerror: null,
        abort() {},
        objectStore() {
          return {
            get(id) {
              return makeReq((r) => {
                r.result = storeMap.get(id);
                r.onsuccess?.();
              });
            },
            put(row) {
              storeMap.set(row.id, row);
              queueMicrotask(() => tx.oncomplete?.());
            },
            clear() {
              storeMap.clear();
              queueMicrotask(() => tx.oncomplete?.());
            },
            count() {
              return makeReq((r) => {
                r.result = storeMap.size;
                r.onsuccess?.();
              });
            },
            getAll() {
              return makeReq((r) => {
                r.result = Array.from(storeMap.values());
                r.onsuccess?.();
              });
            },
            delete(id) {
              storeMap.delete(id);
            },
          };
        },
      };
      return tx;
    },
  };
  return {
    _store: storeMap,
    open() {
      return makeReq((r) => {
        r.result = db;
        r.onupgradeneeded?.();
        r.onsuccess?.();
      });
    },
  };
}

function makeFakeDoc({
  playlogRows = [],
  scoreListRows = [],
  hasScoreListWrapper = true,
  hasScoreListStructure = true,
  isLoginPage = false,
  isMaintenance = false,
  playerName = null,
  officialRating = null,
  gameVer = null,
  musicDetailRows = null,
  genreText = 'POPS & ANIME',
} = {}) {
  const makeSelectorMatch = (sel) => {
    if (sel.includes('segaId')) return isLoginPage ? {} : null;
    if (sel.includes('login')) return isLoginPage ? {} : null;
    if (sel.includes('#maintenance') || sel.includes('.err_block') || sel.includes('.container_red')) {
      return isMaintenance ? {} : null;
    }
    if (sel === '.name_block') return playerName ? { textContent: playerName } : null;
    if (sel === '.rating_block') return officialRating !== null ? { textContent: String(officialRating) } : null;
    if (sel === 'select[name=version] option:last-of-type') {
      return gameVer !== null ? { value: String(gameVer) } : null;
    }
    if (sel === '.t_r.blue') return { textContent: genreText };
    if (sel === '.main_wrapper.t_c') {
      if (!hasScoreListWrapper) return null;
      return {
        querySelector: (sub) => {
          if (hasScoreListStructure && /screw_block|w_450|music_name_block|music_score_block|select/.test(sub)) {
            return {};
          }
          return null;
        },
      };
    }
    if (/select\[name="genre"\]|musicGenre/.test(sel)) {
      return hasScoreListStructure ? {} : null;
    }
    return null;
  };

  return {
    querySelector: makeSelectorMatch,
    querySelectorAll(sel) {
      if (sel === '.main_wrapper .p_10.t_l.f_0.v_b') return playlogRows;
      if (sel === '.main_wrapper.t_c .m_15') return scoreListRows;
      return [];
    },
    getElementById(id) {
      if (!musicDetailRows) return null;
      const trs = musicDetailRows[id];
      if (!trs) return null;
      return {
        querySelectorAll(sel) {
          return sel === 'tr' ? trs : [];
        },
      };
    },
  };
}

function makePlaylogRow({
  songName,
  chartType = 'dx',
  diff = 'master',
  achievement = 100.5,
  isNewRecord = false,
  fcap = null,
  sync = null,
  dxPlayer = 900,
  dxMax = 1000,
  dateStr = '2026/12/25 18:00',
  imgSrc = '/maimai-mobile/img/Music/abc.png',
}) {
  const stampImgs = [
    { getAttribute: () => (fcap ? `/img/${fcap}.png?ver=1` : '/img/back.png') },
    { getAttribute: () => (sync ? `/img/${sync}.png?ver=1` : '/img/back.png') },
  ];
  return {
    id: '',
    children: [{}, { className: `playlog_${diff}_inner` }],
    querySelector(sel) {
      if (sel === '.m_5.p_5.f_13') return { childNodes: [{ nodeType: 3, textContent: songName }] };
      if (sel === '.playlog_music_kind_icon_utage') return null;
      if (sel === '.playlog_music_kind_icon') {
        return { getAttribute: () => (chartType === 'std' ? '/img/music_standard.png' : '/img/music_dx.png') };
      }
      if (sel === '.music_img') return { getAttribute: () => imgSrc };
      if (sel === '.playlog_achievement_txt') return { textContent: `${achievement.toFixed(4)}%` };
      if (sel === '.playlog_achievement_label_block + img.playlog_achievement_newrecord') {
        return isNewRecord ? {} : null;
      }
      if (sel === '.playlog_result_innerblock .playlog_score_block') {
        return dxMax > 0 ? { textContent: `${dxPlayer} / ${dxMax}` } : null;
      }
      if (sel === '.sub_title') return { textContent: dateStr, children: [{}, { textContent: dateStr }] };
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.playlog_result_innerblock > img') return stampImgs;
      return [];
    },
  };
}

function makeScoreListRow({
  songName,
  chartType = 'dx',
  achievement = 100.0,
  lvText = '14',
  idx = 'idx1',
  fcap = null,
  sync = null,
  dxPlayer = 900,
  dxMax = 1000,
}) {
  const fcapFile = fcap ? `music_icon_${fcap}.png` : 'music_icon_back.png';
  const syncFile = sync ? `music_icon_${sync}.png` : 'music_icon_back.png';
  const badgeImgs = [
    { getAttribute: () => `/img/${syncFile}?ver=1.0` },
    { getAttribute: () => `/img/${fcapFile}?ver=1.0` },
    { getAttribute: () => '/img/music_icon_other.png' },
  ];
  const scoreBlocks = [
    { textContent: `${achievement.toFixed(4)}%` },
    { childNodes: [{ nodeType: 3, nodeValue: `${dxPlayer} / ${dxMax}` }] },
  ];
  const classes = new Set(['w_450', 'm_15', 'p_r', 'f_0']);
  return {
    id: chartType === 'std' ? 'sta_1' : 'dx_1',
    classList: { contains: (c) => classes.has(c) },
    children: [{ querySelectorAll: (s) => (s === 'img.f_r' ? badgeImgs : []) }],
    querySelector(sel) {
      if (sel === '.music_name_block') return { textContent: songName };
      if (sel === '.basic_block.break') return null;
      if (sel === '.music_lv_block') return { textContent: lvText };
      if (sel === 'input[name="idx"]') return { value: idx };
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.music_score_block') return scoreBlocks;
      return [];
    },
  };
}

function makeGenreHeaderRow(genreName) {
  return {
    classList: { contains: (c) => c === 'screw_block' },
    textContent: genreName,
  };
}

function withGlobals(overrides, fn) {
  const saved = {};
  for (const k of Object.keys(overrides)) {
    saved[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, {
      value: overrides[k],
      configurable: true,
      writable: true,
    });
  }
  const restore = () => {
    for (const k of Object.keys(overrides)) {
      if (saved[k]) Object.defineProperty(globalThis, k, saved[k]);
      else delete globalThis[k];
    }
  };
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      return res.finally(restore);
    }
    restore();
    return res;
  } catch (e) {
    restore();
    throw e;
  }
}

test('[P0 #1] player scopes isolate regions/players and migrate legacy cache atomically', () => {
  const sAliceIntl = buildPlayerScopeKey('intl', { playerName: 'Alice' });
  const sBobIntl = buildPlayerScopeKey('intl', { playerName: 'Bob' });
  const sAliceJp = buildPlayerScopeKey('jp', { playerName: 'Alice' });
  const sAliceLower = buildPlayerScopeKey('intl', { playerName: 'alice' });

  assert.notEqual(sAliceIntl, sBobIntl);
  assert.notEqual(sAliceIntl, sAliceJp);
  assert.notEqual(sAliceIntl, sAliceLower);
  assert.equal(buildPlayerScopeKey('intl', { playerName: '  ' }), null);

  // 模擬部分配額錯誤時，舊版資料絕不能被提前刪除
  const failingLs = makeMemoryLocalStorage({
    failKeys: new Set([`${STORAGE_PREFIX}${getScopedStorageKey('play_counts_v1', sAliceIntl)}`]),
  });
  withGlobals({ localStorage: failingLs }, () => {
    lsSet('scores', {
      region: 'intl',
      profile: { playerName: 'Alice' },
      records: [{ songName: 'SongA', achievement: 100.0 }],
    });
    lsSet('play_counts_v1', { data: { byKey: { a: [3, '2026/12/01 10:00'] }, byIdx: {} }, expireAt: Date.now() + 10000 });
    lsSet('overrides', 'SongA##dx##mas##14.1');

    const res = migrateLegacyUnscopedPlayerData(buildPlayerScopeKey, 'intl');
    assert.equal(res.migrated, false);
    assert.ok(lsGet('scores'));
    assert.ok(lsGet('play_counts_v1'));
    assert.ok(lsGet('overrides'));
  });

  // 正常遷移：命名舊資料歸屬 Alice，唔會混入 Bob
  const okLs = makeMemoryLocalStorage();
  withGlobals({ localStorage: okLs }, () => {
    lsSet('scores', {
      region: 'intl',
      profile: { playerName: 'Alice' },
      records: [{ songName: 'AliceSong', achievement: 100.5 }],
    });
    lsSet('play_counts_v1', { data: { byKey: { k: [9, '2026/12/02 10:00'] }, byIdx: {} }, expireAt: Date.now() + 10000 });
    lsSet('overrides', 'AliceSong##dx##mas##14.5');

    const res = migrateLegacyUnscopedPlayerData(buildPlayerScopeKey, 'intl');
    assert.equal(res.migrated, true);
    assert.equal(res.scopeId, sAliceIntl);
    assert.equal(res.isUnnamed, false);
    assert.equal(lsGet('scores'), null);
    assert.equal(lsGet(getScopedStorageKey('scores', sAliceIntl)).records[0].songName, 'AliceSong');
    assert.equal(lsGet(getScopedStorageKey('scores', sBobIntl)), null);
    assert.equal(lsGet(getScopedStorageKey('overrides', sAliceIntl)), 'AliceSong##dx##mas##14.5');
    assert.equal(lsGet(getScopedStorageKey('overrides', sBobIntl)), null);
  });

  // 無玩家名稱嘅舊版快取必須歸入 legacy_intl，不可歸入 Bob
  const unnamedLs = makeMemoryLocalStorage();
  withGlobals({ localStorage: unnamedLs }, () => {
    lsSet('scores', {
      region: 'intl',
      profile: { playerName: null },
      records: [{ songName: 'MysterySong', achievement: 99.0 }],
    });
    const res = migrateLegacyUnscopedPlayerData(buildPlayerScopeKey, 'intl');
    assert.equal(res.isUnnamed, true);
    assert.equal(res.scopeId, 'legacy_intl');
    assert.equal(lsGet(getScopedStorageKey('scores', sBobIntl)), null);
    assert.equal(lsGet(getScopedStorageKey('scores', 'legacy_intl')).records[0].songName, 'MysterySong');
  });
});

test('[P0 #2] clearing cache blocks in-flight cover IDB, DB, dxrMeta, arcades, and scraper write-backs', async () => {
  const ls = makeMemoryLocalStorage();
  const idb = makeFakeIndexedDb();

  let resolveCoverFetch;
  let resolveDbFetch;
  let aborted = false;

  const mockFetch = (url, opts) => {
    if (String(url).includes('otoge-db.net/maimai/jacket/')) {
      return new Promise((resolve) => {
        if (opts?.signal) {
          opts.signal.addEventListener('abort', () => {
            aborted = true;
            resolve({ ok: false });
          });
        }
        resolveCoverFetch = () =>
          resolve({
            ok: true,
            blob: async () => new Blob([new Uint8Array(128)], { type: 'image/png' }),
          });
      });
    }
    return new Promise((resolve) => {
      resolveDbFetch = () =>
        resolve({
          ok: true,
          headers: { get: () => null },
          json: async () => ({
            songs: [{ debut: 27, name: 'Test', dx: 1, lv: [4, 7, 10, 14.0] }],
            sheetMeta: { s1: {} },
            tags: [],
            aliasesBySong: {},
            venues: [{ n: 'Arcade1', c: 'HK' }],
          }),
        });
    });
  };

  await withGlobals(
    {
      localStorage: ls,
      indexedDB: idb,
      fetch: mockFetch,
      createImageBitmap: async () => ({ width: 64, height: 64, close() {} }),
    },
    async () => {
      clearScraperCaches();
      const coverTask = loadCoverFast(['https://otoge-db.net/maimai/jacket/abc.png']);
      await new Promise((r) => setTimeout(r, 15));
      const cleared = await clearCoverCache();
      assert.equal(cleared, true);
      assert.equal(aborted, true);
      if (resolveCoverFetch) resolveCoverFetch();
      const coverRes = await coverTask;
      assert.equal(coverRes, null);
      assert.equal(idb._store.size, 0);

      // DB、dxrMeta、arcades 與 game_ver 在清快取後回傳均唔可以寫回 localStorage
      const dbTask = loadSongDatabase(27, 'intl', null, { preferredSource: 'bundle', forceRefresh: true });
      await new Promise((r) => setTimeout(r, 10));
      bumpCacheEpoch();
      resolveDbFetch();
      await dbTask;
      assert.equal(ls._map.size, 0);

      let resolveMeta;
      globalThis.fetch = () =>
        new Promise((r) => {
          resolveMeta = () => r({ ok: true, headers: { get: () => null }, json: async () => ({ sheetMeta: { k: {} }, tags: [], aliasesBySong: {} }) });
        });
      const metaTask = fetchDxrMetaFast(true);
      await new Promise((r) => setTimeout(r, 5));
      bumpCacheEpoch();
      resolveMeta();
      await metaTask;
      assert.equal(lsGet('src_dxr_meta_v1'), null);

      let resolveArc;
      globalThis.fetch = () =>
        new Promise((r) => {
          resolveArc = () => r({ ok: true, headers: { get: () => null }, json: async () => ({ venues: [{ n: 'V', c: 'HK' }] }) });
        });
      const arcTask = fetchArcadesFast(true);
      await new Promise((r) => setTimeout(r, 5));
      bumpCacheEpoch();
      resolveArc();
      await arcTask;
      assert.equal(lsGet('arcades_v1'), null);

      // detectGameVersion + fetchSongGenreByIdx
      let resolveVer;
      globalThis.fetch = () =>
        new Promise((r) => {
          resolveVer = () => r({ ok: true, text: async () => '<select name="version"><option value="27"></option></select>' });
        });
      globalThis.DOMParser = class {
        parseFromString() {
          return makeFakeDoc({ gameVer: 27 });
        }
      };
      const verTask = detectGameVersion(makeFakeDoc());
      await new Promise((r) => setTimeout(r, 5));
      bumpCacheEpoch();
      resolveVer();
      await verTask;
      assert.equal(lsGet('game_ver'), null);

      let resolveGenre;
      globalThis.fetch = () =>
        new Promise((r) => {
          resolveGenre = () => r({ ok: true, text: async () => '<div class="t_r blue">maimai</div>' });
        });
      const gTask = fetchSongGenreByIdx('g1');
      await new Promise((r) => setTimeout(r, 140));
      bumpCacheEpoch();
      resolveGenre();
      await gTask;
      clearScraperCaches();
      assert.equal(getCacheEpoch() > 0, true);
    }
  );
});

test('[P0 #3] score list structure validation rejects malformed HTTP 200 HTML', async () => {
  assert.equal(isValidScoreListDoc(makeFakeDoc({ hasScoreListWrapper: false })), false);
  assert.equal(isValidScoreListDoc(makeFakeDoc({ isLoginPage: true })), false);
  assert.equal(isValidScoreListDoc(makeFakeDoc({ hasScoreListWrapper: true, hasScoreListStructure: false })), false);
  assert.equal(isValidScoreListDoc(makeFakeDoc({ hasScoreListWrapper: true, hasScoreListStructure: true })), true);

  await assert.rejects(
    () => fetchDifficultyScores(Difficulty.MASTER, '/x', 27, new Set(), null, makeFakeDoc({ hasScoreListWrapper: false })),
    /結構異常/
  );
});

test('[P0 #4 & #5] mergePlaylogsIntoState freezes cursor on gap and verifyDeltaConsistency rejects 0 rows', () => {
  const k = getSongKey('SongA', 'POPS', ChartType.DX, Difficulty.MASTER);
  const existing = [
    {
      _key: k,
      songName: 'SongA',
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 99.0,
      fcap: null,
      sync: null,
      dxscore: null,
    },
  ];
  const lastCursor = {
    latestPlayTs: parseMaimaiPlayDate('2026/12/20 12:00'),
    seenFingerprints: ['old-fp'],
  };
  const fiftyNew = Array.from({ length: 50 }, (_, i) => ({
    key: k,
    songName: 'SongA',
    genre: 'POPS',
    chartType: ChartType.DX,
    difficulty: Difficulty.MASTER,
    achievement: 99.5,
    fcap: 'FC',
    sync: 'FS',
    dxscore: { player: 900, max: 1000, ratio: 0.9 },
    playDateStr: `2026/12/25 18:${String(59 - i).padStart(2, '0')}`,
    playTs: parseMaimaiPlayDate(`2026/12/25 18:${String(59 - i).padStart(2, '0')}`),
    fingerprint: `new-gap-${i}`,
  }));

  const gapRes = mergePlaylogsIntoState({ existingRecords: existing, playlogs: fiftyNew, lastCursor });
  assert.equal(gapRes.hasPlaylogGap, true);
  assert.deepEqual(gapRes.nextCursor, lastCursor);

  // 缺時間戳嘅 50 場同樣唔可以推進游標
  const fiftyMissingTs = fiftyNew.map((r) => ({ ...r, playTs: 0 }));
  const gapMissing = mergePlaylogsIntoState({ existingRecords: existing, playlogs: fiftyMissingTs, lastCursor });
  assert.equal(gapMissing.hasPlaylogGap, true);
  assert.deepEqual(gapMissing.nextCursor, lastCursor);

  // 0 筆遊玩紀錄必須拒絕差量成功
  const zeroCheck = verifyDeltaConsistency({
    ratingData: { total: 15000, estimatedCount: 0, unknownFcapTargetCount: 0 },
    officialRating: 15000,
    hasPlaylogGap: false,
    playlogCount: 0,
  });
  assert.equal(zeroCheck.ok, false);
  assert.match(zeroCheck.reason, /0 筆/);
});

test('[P1 #6] fetchRecentPlays and score-list backfill preserve best achievement, AP/FC, SYNC, and DX Score', async () => {
  const recentDoc = makeFakeDoc({
    playlogRows: [
      makePlaylogRow({
        songName: 'MergeSong',
        achievement: 100.6,
        isNewRecord: true,
        fcap: 'fc',
        sync: 'fs',
        dxPlayer: 910,
        dxMax: 1000,
      }),
      makePlaylogRow({
        songName: 'MergeSong',
        achievement: 100.2,
        isNewRecord: false,
        fcap: 'ap',
        sync: 'fsdplus',
        dxPlayer: 980,
        dxMax: 1000,
      }),
    ],
  });
  const visited = new Set();
  const { records } = await fetchRecentPlays(27, visited, recentDoc);
  assert.equal(records.length, 1);
  assert.equal(records[0].achievement, 100.6);
  assert.equal(records[0].fcap, 'AP');
  assert.equal(records[0].sync, 'FSD+');
  assert.equal(records[0].dxscore.player, 980);

  // backfill from score list: list has higher achievement + AP+ + idx + genre + lvText, lower sync/dx
  const backfillMap = new Map([[records[0]._key, records[0]]]);
  records[0].fcapUnknown = true;
  const listDoc = makeFakeDoc({
    scoreListRows: [
      makeGenreHeaderRow('ORIGINAL'),
      makeScoreListRow({
        songName: 'MergeSong',
        achievement: 100.75,
        lvText: '14+',
        idx: 'song_idx_99',
        fcap: 'app',
        sync: 'fs',
        dxPlayer: 920,
        dxMax: 1000,
      }),
    ],
  });
  parseDifficultyScoresFromDoc(listDoc, Difficulty.MASTER, 27, visited, backfillMap);
  assert.equal(records[0].achievement, 100.75);
  assert.equal(records[0].fcap, 'AP+');
  assert.equal(records[0].sync, 'FSD+');
  assert.equal(records[0].dxscore.player, 980);
  assert.equal(records[0].idx, 'song_idx_99');
  assert.equal(records[0].genre, 'ORIGINAL');
  assert.equal(records[0].officialLvText, '14+');
  assert.equal(records[0].fcapUnknown, false);
});

test('[P1 #7] unplayed candidates are not truncated to 60 before filtering and potential sorting', () => {
  const db = new SongDatabase(27, 'intl');
  const records = [];
  // 填滿 15 首 B15（定數 13.0 SSS+ -> floor ~291）
  for (let i = 0; i < 15; i++) {
    const name = `Played_${i}`;
    db.insertOrUpdateSong({ name, genre: 'POPS', dx: ChartType.DX, debut: 27, lv: [5, 8, 11, 13.0, 0] });
    records.push({
      songName: name,
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 100.5,
      fcap: null,
      sync: null,
      dxscore: null,
    });
  }
  // 新增 80 張較低定數未玩 EXP（13.1）+ 5 張最高潛力未玩 MAS（14.8）
  for (let i = 0; i < 80; i++) {
    db.insertOrUpdateSong({ name: `Easy_${i}`, genre: 'POPS', dx: ChartType.DX, debut: 27, lv: [5, 8, 13.1, 0, 0] });
  }
  for (let i = 0; i < 5; i++) {
    db.insertOrUpdateSong({ name: `Hard_${i}`, genre: 'POPS', dx: ChartType.DX, debut: 27, lv: [5, 8, 11, 14.8, 0] });
  }

  const data = analyzeRating(db, records, 'intl', 27, '');
  assert.equal(data.unplayedNewCandidates.length, 85);
  const topMasByPotential = data.unplayedNewCandidates
    .filter((r) => r.difficulty === Difficulty.MASTER)
    .sort((a, b) => b.maxDelta - a.maxDelta);
  assert.equal(topMasByPotential.length, 5);
  assert.equal(topMasByPotential[0].level, 14.8);
});

test('[P1 #8] play counts cache strictly enforces 30-day TTL without extending old entries', () => {
  const now = Date.now();
  const oldTs = now - PC_CACHE_TTL_MS - 1000;
  const freshTs = now - 5 * 24 * 60 * 60 * 1000;
  const kOld = getSongKey('OldSong', 'POPS', ChartType.DX, Difficulty.MASTER);
  const kFresh = getSongKey('FreshSong', 'POPS', ChartType.DX, Difficulty.MASTER);
  const kLegacyOld = getSongKey('LegacyOldSong', 'POPS', ChartType.DX, Difficulty.MASTER);

  const pc = {
    byIdx: { idxOld: oldTs, idxFresh: freshTs },
    byKey: {
      [kOld]: [12, '2026/11/01 12:00'],
      [kFresh]: [5, '2026/12/22 12:00'],
      [kLegacyOld]: [8, '2026/11/01 12:00'],
    },
    keyTs: { [kOld]: oldTs, [kFresh]: freshTs },
  };
  const records = [
    { songName: 'LegacyOldSong', genre: 'POPS', chartType: ChartType.DX, difficulty: Difficulty.MASTER, idx: 'idxOld' },
  ];
  const pruned = pruneExpiredPlayCounts(pc, now, PC_CACHE_TTL_MS, records, true, 0);
  assert.equal(pruned.byIdx.idxOld, undefined);
  assert.equal(pruned.byIdx.idxFresh, freshTs);
  assert.equal(pruned.byKey[kOld], undefined);
  assert.equal(pruned.byKey[kLegacyOld], undefined);
  assert.deepEqual(pruned.byKey[kFresh], [5, '2026/12/22 12:00']);

  // wrapper 過期必須全部清空
  const expiredAll = pruneExpiredPlayCounts(pc, now, PC_CACHE_TTL_MS, records, false, 0);
  assert.deepEqual(expiredAll.byKey, {});
  assert.deepEqual(expiredAll.byIdx, {});

  // 儲存快取時 expireAt 不可無條件延長舊條目壽命
  const expAt = computePlayCountsCacheExpireAt({ byIdx: { onlyOld: oldTs }, keyTs: {} }, now, PC_CACHE_TTL_MS);
  assert.equal(expAt, oldTs + PC_CACHE_TTL_MS);
  assert.ok(expAt < now);
});

test('[P1 #10] magic cache key isolates intl and jp regionInfo', async () => {
  const ls = makeMemoryLocalStorage();
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('magic.json')) {
      return {
        ok: true,
        headers: { get: () => null },
        json: async () => [{ name: 'RegionSong', dx: 1, lv: [5, 8, 11, 14.0, 0] }],
      };
    }
    if (u.includes('/song-info/intl.json')) {
      return {
        ok: true,
        headers: { get: () => null },
        json: async () => ({ standard: {}, dx: { 26: ['RegionSong'] }, dxIco: { 26: ['intl_ico'] } }),
      };
    }
    if (u.includes('/song-info/jp.json')) {
      return {
        ok: true,
        headers: { get: () => null },
        json: async () => ({ standard: {}, dx: { 27: ['RegionSong'] }, dxIco: { 27: ['jp_ico'] } }),
      };
    }
    return { ok: false, status: 404 };
  };

  await withGlobals({ localStorage: ls, fetch: mockFetch }, async () => {
    const intlInfo = await loadSongDatabase(27, 'intl', null, { preferredSource: 'magic' });
    const jpInfo = await loadSongDatabase(27, 'jp', null, { preferredSource: 'magic' });
    assert.equal(intlInfo.db.getSongProperties('RegionSong', '', ChartType.DX).debut, 26);
    assert.equal(jpInfo.db.getSongProperties('RegionSong', '', ChartType.DX).debut, 27);
    assert.ok(lsGet('src_magic_27_intl'));
    assert.ok(lsGet('src_magic_27_jp'));
    assert.equal(lsGet('src_magic_27_intl').data.region, 'intl');
    assert.equal(lsGet('src_magic_27_jp').data.region, 'jp');

    // 離線備援遇舊版無 region 快取時必須丟棄 regionInfo，防止錯區服污染
    ls.clear();
    lsSet('src_magic_27', {
      expireAt: Date.now() - 1000,
      data: {
        source: 'magic',
        songs: [{ name: 'LegacyRegionSong', dx: 1, debut: 25, lv: [5, 8, 11, 13.5, 0] }],
        regionInfo: { dx: { 27: ['LegacyRegionSong'] } },
      },
    });
    globalThis.fetch = async () => {
      throw new Error('offline');
    };
    const offline = await loadSongDatabase(27, 'jp', null, { preferredSource: 'magic' });
    assert.equal(offline.isExpiredCache, true);
    assert.equal(offline.db.getSongProperties('LegacyRegionSong', '', ChartType.DX).debut, 25);
  });
});

test('[P1 #11] storage writers return false on localStorage quota errors', () => {
  const ls = makeMemoryLocalStorage({ failOnWrite: true });
  withGlobals({ localStorage: ls }, () => {
    assert.equal(saveCachedWithTTL('k', { a: 1 }), false);
    assert.equal(trySaveBootMeta({ total: 15000 }).ok, false);
  });
});

test('[P2 #14] third-party cover disabling blocks URLs, pool fetches, and idle prewarm', async () => {
  const cu = {
    primary: 'https://otoge-db.net/maimai/jacket/a.png',
    fallback: 'https://reiwa.f5.si/jackets/maimai/a.webp',
    fallback2: 'https://shama.dxrating.net/images/cover/v2/a.jpg',
  };
  assert.deepEqual(filterCoverUrls(cu, false, 'https://maimaidx-eng.com'), {
    primary: '',
    fallback: '',
    fallback2: '',
  });
  assert.deepEqual(
    filterCoverUrls(
      { primary: '/maimai-mobile/img/Music/local.png', fallback: cu.primary, fallback2: '' },
      false,
      'https://maimaidx-eng.com'
    ),
    {
      primary: '/maimai-mobile/img/Music/local.png',
      fallback: '',
      fallback2: '',
    }
  );

  let fetchCalls = 0;
  await withGlobals(
    {
      fetch: async () => {
        fetchCalls++;
        return { ok: false };
      },
    },
    async () => {
      const map = await loadImagesPool([{ key: 'k1', coverUrls: cu }], 4, null, {
        allowThirdParty: false,
        sameOrigin: 'https://maimaidx-eng.com',
      });
      assert.equal(map.get('k1'), null);
      prewarmB50CoversIdle(
        { newRecords: [{ coverUrls: cu }], oldRecords: [], newTopCount: 1, oldTopCount: 0 },
        { allowThirdParty: false }
      );
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(fetchCalls, 0);
    }
  );
});

test('[P2 #15] iOS Safari clipboard fallback configures textarea safely and reports failure', async () => {
  let removed = false;
  let attrs = {};
  let focusedOpts = null;
  let selectionArgs = null;
  const fakeTa = {
    value: '',
    readOnly: false,
    style: {},
    setAttribute(k, v) {
      attrs[k] = v;
    },
    focus(opts) {
      focusedOpts = opts;
    },
    select() {},
    setSelectionRange(a, b) {
      selectionArgs = [a, b];
    },
    remove() {
      removed = true;
    },
  };
  const fakeDoc = {
    body: { appendChild() {} },
    createElement: () => fakeTa,
    execCommand: () => false,
  };
  const failingNav = {
    clipboard: {
      writeText: async () => {
        throw new Error('NotAllowedError');
      },
    },
  };

  const failRes = await copyTextWithFallback('B50 text', fakeDoc, failingNav);
  assert.deepEqual(failRes, { ok: false, method: 'none' });
  assert.equal(fakeTa.readOnly, true);
  assert.equal(attrs.readonly, '');
  assert.equal(fakeTa.style.fontSize, '16px');
  assert.deepEqual(focusedOpts, { preventScroll: true });
  assert.deepEqual(selectionArgs, [0, 8]);
  assert.equal(removed, true);

  fakeDoc.execCommand = () => true;
  const okRes = await copyTextWithFallback('B50 text', fakeDoc, failingNav);
  assert.deepEqual(okRes, { ok: true, method: 'execCommand' });
});

test('[P2 #16 & #17] workflow restricts contents: write to refresh-data job and README reflects v2.0.2 caveats', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/update-data.yml'), 'utf8');
  assert.match(wf, /^permissions:\s*\n\s+contents:\s*read/m);
  const testBlock = wf.split('refresh-data:')[0];
  assert.doesNotMatch(testBlock, /contents:\s*write/);
  const refreshBlock = wf.split('refresh-data:')[1] || '';
  assert.match(refreshBlock, /github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch'/);
  assert.match(refreshBlock, /contents:\s*write/);

  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /v2\.0\.2/);
  assert.match(readme, /50 場/);
  assert.match(readme, /第三方/);
  assert.match(readme, /localStorage/);
  assert.match(readme, /clear_gen_v1/);
  assert.match(readme, /crossorigin="anonymous"/);
  assert.match(readme, /零 Cookie/);
  assert.match(readme, /同名/);
  assert.doesNotMatch(readme, /不含 cookies \/ referrer/);
  assert.doesNotMatch(readme, /跨重開瀏覽器免重載/);
});

test('sandboxed bundled userscript enforces empty-state clear cache, passive gap freeze, and pagination over 400 rows', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'maimai-b50-private.user.js'), 'utf8');
  // 確認關鍵修復已打包入最終 userscript
  assert.match(code, /@version\s+2\.0\.2/);
  assert.match(code, /btn-clear-cache-empty/);
  assert.match(code, /chk-third-party-covers/);
  assert.match(code, /btn-tbl-next/);
  assert.match(code, /btn-tbl-more/);
  assert.match(code, /btn-tbl-all/);
  assert.match(code, /openManualCopyModal/);
  assert.match(code, /playlog_gap_v1/);
  assert.match(code, /clear_gen_v1/);
  assert.match(code, /crossorigin="anonymous"/);
  assert.doesNotMatch(code, /renderTable\(list\.slice\(0, 400\)\)/);

  // 實跑沙箱：驗證 /record/ 無玩家名稱時拒絕寫入，有玩家名稱＋50場斷層時唔推進 cursor、唔累加 playCounts 且必須標記 gap
  const lsStore = new Map();
  const aliceScope = buildPlayerScopeKey('intl', { playerName: 'Alice' });
  const songAKey = getSongKey('SongA', 'POPS', ChartType.DX, Difficulty.MASTER);
  const oldCursor = {
    latestPlayTs: parseMaimaiPlayDate('2026/12/20 12:00'),
    seenFingerprints: ['fp-old'],
  };
  const oldTs = parseMaimaiPlayDate('2026/12/20 12:00');
  lsStore.set(
    `${STORAGE_PREFIX}boot_meta_v2`,
    JSON.stringify({ total: 15000, showPageConstants: false, activePlayerScope: aliceScope, region: 'intl', gameVer: 27 })
  );
  lsStore.set(
    `${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`,
    JSON.stringify({
      region: 'intl',
      gameVer: 27,
      profile: { playerName: 'Alice', officialRating: 15000 },
      timestamp: oldTs,
      playlogCursor: oldCursor,
      records: [
        {
          songName: 'SongA',
          genre: 'POPS',
          chartType: ChartType.DX,
          difficulty: Difficulty.MASTER,
          achievement: 100.0,
          fcap: 'FC',
          sync: 'FS',
          dxscore: { player: 900, max: 1000, ratio: 0.9 },
          idx: 'idx_a',
        },
      ],
    })
  );
  lsStore.set(
    `${STORAGE_PREFIX}${getScopedStorageKey('play_counts_v1', aliceScope)}`,
    JSON.stringify({
      expireAt: Date.now() + 86400000 * 29,
      data: {
        byKey: { [songAKey]: [42, ''] },
        byIdx: { idx_a: Date.now() - 86400000 },
        keyTs: { [songAKey]: Date.now() - 86400000 },
      },
    })
  );

  const fiftyRows = Array.from({ length: 50 }, (_, i) =>
    makePlaylogRow({
      songName: 'SongA',
      achievement: 100.1,
      dateStr: `2026/12/26 18:${String(59 - i).padStart(2, '0')}`,
    })
  );

  const runScenario = ({ playerName, failSetItem = false }) => {
    let idleCb = null;
    const makeEl = () => ({
      id: '',
      textContent: '',
      innerHTML: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {},
      appendChild(c) { return c; },
      attachShadow() {
        return {
          innerHTML: '',
          appendChild() {},
          getElementById(id) {
            if (id === 'fab-rt') return { textContent: '' };
            if (id === 'fab') return { onclick: null };
            if (id === 'toast') return { textContent: '', classList: { add() {}, remove() {} } };
            return null;
          },
        };
      },
    });
    const fakeDoc = makeFakeDoc({ playlogRows: fiftyRows, playerName, officialRating: 15000 });
    fakeDoc.body = makeEl();
    fakeDoc.head = makeEl();
    fakeDoc.createElement = makeEl;
    fakeDoc.getElementById = () => null;
    fakeDoc.addEventListener = () => {};
    const sandbox = {
      console,
      setTimeout: (fn) => { idleCb = fn; return 1; },
      clearTimeout: () => {},
      location: { origin: 'https://maimaidx-eng.com', pathname: '/maimai-mobile/record/', search: '' },
      localStorage: {
        get length() { return lsStore.size; },
        key(i) { return Array.from(lsStore.keys())[i] ?? null; },
        getItem(k) { return lsStore.get(k) ?? null; },
        setItem(k, v) {
          if (failSetItem) throw new Error('QuotaExceededError');
          lsStore.set(k, v);
        },
        removeItem(k) { lsStore.delete(k); },
      },
      document: fakeDoc,
      addEventListener() {},
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.top = sandbox;
    vm.runInNewContext(code, sandbox);
    if (idleCb) idleCb();
  };

  // 1. 無玩家名稱 -> 唔可以寫入 gap 旗標或推進游標
  runScenario({ playerName: null });
  assert.equal(lsStore.has(`${STORAGE_PREFIX}${getScopedStorageKey('playlog_gap_v1', aliceScope)}`), false);

  // 2. 有玩家名稱「Alice」且出現 50 場斷層（重開 3 次） -> 唔可以推進游標或重複累加 playCounts，且必須標記 gap
  runScenario({ playerName: 'Alice' });
  runScenario({ playerName: 'Alice' });
  runScenario({ playerName: 'Alice' });
  const afterGap = JSON.parse(lsStore.get(`${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`));
  const afterPc = JSON.parse(lsStore.get(`${STORAGE_PREFIX}${getScopedStorageKey('play_counts_v1', aliceScope)}`));
  assert.deepEqual(afterGap.playlogCursor, oldCursor);
  assert.equal(afterGap.timestamp, oldTs);
  assert.equal(afterPc.data.byKey[songAKey][0], 42);
  assert.equal(lsStore.get(`${STORAGE_PREFIX}${getScopedStorageKey('playlog_gap_v1', aliceScope)}`), 'true');

  // 3. 實跑沙箱驗證 DB 載入失敗畫面仍有「清除本地快取」按鈕
  const nodes = new Map();
  let fabEl = null;
  let capturedBodyHtml = '';
  const mkEl = (tag) => {
    const el = {
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      textContent: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      _html: '',
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v);
        if (this.id === 'body') capturedBodyHtml = this._html;
      },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {},
      appendChild(c) {
        if (c && c.id) nodes.set(c.id, c);
        this.children.push(c);
        return c;
      },
      attachShadow() {
        const makeShadowNode = (id) => {
          const n = mkEl('DIV');
          n.id = id;
          nodes.set(id, n);
          return n;
        };
        ['header', 'db-bar', 'body', 'detail-backdrop', 'detail-card', 'poster-backdrop', 'poster-card', 'backdrop', 'modal'].forEach(makeShadowNode);
        fabEl = makeShadowNode('fab');
        makeShadowNode('fab-rt');
        makeShadowNode('toast');
        return {
          innerHTML: '',
          appendChild() {},
          getElementById(id) {
            if (!nodes.has(id)) makeShadowNode(id);
            return nodes.get(id);
          },
        };
      },
      querySelectorAll: () => [],
    };
    return el;
  };
  const emptyDoc = makeFakeDoc({ playerName: 'Alice' });
  emptyDoc.body = mkEl('body');
  emptyDoc.head = mkEl('head');
  emptyDoc.createElement = mkEl;
  emptyDoc.getElementById = () => null;
  emptyDoc.addEventListener = () => {};
  const ls2 = makeMemoryLocalStorage();
  const sandbox2 = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    fetch: async () => { throw new Error('offline'); },
    location: { origin: 'https://maimaidx-eng.com', pathname: '/maimai-mobile/home/', search: '' },
    localStorage: ls2,
    document: emptyDoc,
    addEventListener() {},
  };
  sandbox2.window = sandbox2;
  sandbox2.self = sandbox2;
  sandbox2.top = sandbox2;
  vm.runInNewContext(code, sandbox2);
  await fabEl.onclick();
  assert.match(capturedBodyHtml, /id="btn-clear-cache-empty"/);
  assert.match(capturedBodyHtml, /id="chk-third-party-covers-empty"/);
  // 點擊空狀態清除快取必須清空 localStorage 並保留遞增後的 clear_gen_v1
  ls2.setItem(`${STORAGE_PREFIX}garbage`, '1');
  await nodes.get('btn-clear-cache-empty').onclick();
  assert.equal(ls2.getItem(`${STORAGE_PREFIX}garbage`), null);
  assert.equal(ls2.getItem(`${STORAGE_PREFIX}${CLEAR_GEN_KEY}`), '1');
});

test('sandboxed bundled userscript enforces partial-sync guard, quota error notice, 0-row playCount, account isolation, and 450-row table pagination', async () => {
  const code = fs.readFileSync(path.join(ROOT, 'maimai-b50-private.user.js'), 'utf8');
  const aliceScope = buildPlayerScopeKey('intl', { playerName: 'Alice' });
  const bobScope = buildPlayerScopeKey('intl', { playerName: 'Bob' });

  const createSandbox = ({ ls, playerName, officialRating = 290, fetchImpl, parseImpl, pathname = '/maimai-mobile/home/' }) => {
    const nodes = new Map();
    const htmlById = new Map();
    let idleCb = null;
    const mkEl = (tag) => {
      const el = {
        tagName: String(tag || 'DIV').toUpperCase(),
        id: '',
        textContent: '',
        className: '',
        style: {},
        dataset: {},
        children: [],
        _html: '',
        onclick: null,
        onchange: null,
        scrollTop: 0,
        get innerHTML() { return this._html; },
        set innerHTML(v) {
          this._html = String(v);
          if (this.id) {
            htmlById.set(this.id, this._html);
            for (const m of this._html.matchAll(/<button[^>]*id="([^"]+)"([^>]*)>/g)) {
              const btnId = m[1];
              const attrs = m[2] || '';
              if (!nodes.has(btnId)) {
                const bn = mkEl('BUTTON');
                bn.id = btnId;
                nodes.set(btnId, bn);
              }
              const ds = {};
              for (const dm of attrs.matchAll(/data-([a-z-]+)="([^"]*)"/g)) {
                const camel = dm[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
                ds[camel] = dm[2];
              }
              nodes.get(btnId).dataset = ds;
            }
          }
        },
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        addEventListener() {},
        appendChild(c) { this.children.push(c); return c; },
        attachShadow() {
          const reg = (id) => {
            const n = mkEl('DIV');
            n.id = id;
            nodes.set(id, n);
            return n;
          };
          [
            'header', 'db-bar', 'body', 'detail-backdrop', 'detail-card',
            'poster-backdrop', 'poster-card', 'backdrop', 'modal', 'fab', 'fab-rt', 'toast', 'results-area',
          ].forEach(reg);
          return {
            innerHTML: '',
            appendChild() {},
            getElementById(id) {
              if (!nodes.has(id)) reg(id);
              return nodes.get(id);
            },
          };
        },
        querySelectorAll(sel) {
          if (sel === '.tab' && this.id === 'body') {
            return Array.from((htmlById.get('body') || '').matchAll(/data-tab="([^"]+)"/g)).map((m) => {
              const btn = mkEl('BUTTON');
              btn.dataset = { tab: m[1] };
              nodes.set(`tab:${m[1]}`, btn);
              return btn;
            });
          }
          return [];
        },
      };
      return el;
    };
    const fakeDoc = makeFakeDoc({ playerName, officialRating, gameVer: 27 });
    fakeDoc.body = mkEl('body');
    fakeDoc.head = mkEl('head');
    fakeDoc.createElement = mkEl;
    fakeDoc.getElementById = () => null;
    fakeDoc.addEventListener = () => {};
    const sandbox = {
      console,
      setTimeout: (fn, ms) => {
        if (ms <= 500) queueMicrotask(fn);
        else idleCb = fn;
        return 1;
      },
      clearTimeout: () => {},
      DOMParser: class {
        parseFromString(html) {
          return parseImpl(html);
        }
      },
      fetch: fetchImpl,
      location: { origin: 'https://maimaidx-eng.com', pathname, search: '' },
      localStorage: ls,
      document: fakeDoc,
      addEventListener() {},
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.top = sandbox;
    vm.runInNewContext(code, sandbox);
    return { nodes, htmlById, runIdle: () => idleCb && idleCb() };
  };

  // 準備 Alice 完整舊成績（MASTER + EXPERT）
  const ls = makeMemoryLocalStorage();
  const initialRecords = [
    {
      songName: 'KeepMeMaster',
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 100.5,
      fcap: 'AP',
      sync: 'FS',
      dxscore: { player: 950, max: 1000, ratio: 0.95 },
      idx: 'idx_keep',
    },
    {
      songName: 'KeepMeExpert',
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: Difficulty.EXPERT,
      achievement: 99.8,
      fcap: 'FC',
      sync: null,
      dxscore: null,
      idx: 'idx_exp',
    },
  ];
  const bundleJson = JSON.stringify({
    expireAt: Date.now() + 86400000,
    data: {
      source: 'bundle',
      region: 'intl',
      songs: [
        { debut: 27, name: 'KeepMeMaster', genre: 'POPS', dx: 1, lv: [5, 8, 12.0, 14.0] },
        { debut: 27, name: 'KeepMeExpert', genre: 'POPS', dx: 1, lv: [5, 8, 12.5, 13.5] },
      ],
    },
  });
  ls.setItem(
    `${STORAGE_PREFIX}boot_meta_v2`,
    JSON.stringify({ total: 290, showPageConstants: false, activePlayerScope: aliceScope, region: 'intl', gameVer: 27 })
  );
  ls.setItem(
    `${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`,
    JSON.stringify({
      region: 'intl',
      gameVer: 27,
      profile: { playerName: 'Alice', officialRating: 290 },
      timestamp: Date.now() - 10000,
      playlogCursor: null,
      records: initialRecords,
    })
  );
  ls.setItem(`${STORAGE_PREFIX}src_bundle_intl_v1`, bundleJson);

  // A. 部分難度頁結構異常 -> 拒絕覆蓋，保留 Alice 原本 2 張成績
  const sA = createSandbox({
    ls,
    playerName: 'Alice',
    parseImpl: (html) => {
      if (html === 'HOME_ALICE') return makeFakeDoc({ playerName: 'Alice', officialRating: 290 });
      if (html === 'VALID_MASTER') {
        return makeFakeDoc({
          scoreListRows: [
            makeGenreHeaderRow('POPS'),
            makeScoreListRow({ songName: 'KeepMeMaster', achievement: 100.5, idx: 'idx_keep' }),
          ],
        });
      }
      if (html === 'BROKEN_EXPERT') return makeFakeDoc({ hasScoreListWrapper: false, hasScoreListStructure: false });
      if (html === 'DETAIL_ZERO') return makeFakeDoc({ musicDetailRows: {} });
      return makeFakeDoc({ scoreListRows: [], playlogRows: [] });
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u === '/maimai-mobile/home/') return { ok: true, text: async () => 'HOME_ALICE' };
      if (u.includes('diff=3')) return { ok: true, text: async () => 'VALID_MASTER' };
      if (u.includes('diff=2')) return { ok: true, text: async () => 'BROKEN_EXPERT' };
      if (u.includes('musicDetail')) return { ok: true, text: async () => 'DETAIL_ZERO' };
      if (u.includes('/record/')) return { ok: true, text: async () => 'EMPTY_PLAYLOG' };
      return { ok: true, text: async () => 'EMPTY_VALID' };
    },
  });
  await sA.nodes.get('fab').onclick();
  await sA.nodes.get('btn-fetch').onclick();
  assert.match(sA.htmlById.get('body'), /結構異常/);
  const savedAfterPartial = JSON.parse(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`));
  assert.equal(savedAfterPartial.records.length, 2);
  assert.equal(savedAfterPartial.records[1].songName, 'KeepMeExpert');

  // B. 0 筆遊玩次數掃描 -> 不得將 idx_keep 標記為已完成，且顯示未標記警告
  sA.nodes.get('tab:plays').onclick();
  await sA.nodes.get('btn-pc-scan-b50').onclick();
  assert.equal(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('play_counts_v1', aliceScope)}`), null);
  assert.match(sA.htmlById.get('results-area'), /未標記為已完成/);

  // C. 切換帳號 Alice -> Bob -> 必須隔離 Alice 成績，Bob 初始為空
  const sBob = createSandbox({
    ls,
    playerName: 'Bob',
    parseImpl: () => makeFakeDoc({ scoreListRows: [], playlogRows: [] }),
    fetchImpl: async () => ({ ok: true, text: async () => 'EMPTY_VALID' }),
  });
  await sBob.nodes.get('fab').onclick();
  assert.doesNotMatch(sBob.htmlById.get('body'), /KeepMeMaster/);
  assert.equal(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('scores', bobScope)}`), null);
  assert.equal(
    JSON.parse(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`)).records.length,
    2
  );

  // D. localStorage 寫入失敗時，同步不應回報成功、不更新 boot_meta_v2 且不清除 gap 旗標
  const lsFull = makeMemoryLocalStorage();
  lsFull.setItem(`${STORAGE_PREFIX}src_bundle_intl_v1`, bundleJson);
  lsFull.setItem(
    `${STORAGE_PREFIX}boot_meta_v2`,
    JSON.stringify({ total: 290, showPageConstants: false, activePlayerScope: aliceScope, region: 'intl', gameVer: 27 })
  );
  lsFull.setItem(
    `${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`,
    JSON.stringify({
      region: 'intl',
      gameVer: 27,
      profile: { playerName: 'Alice', officialRating: 290 },
      summary: { total: 290 },
      timestamp: Date.now() - 10000,
      playlogCursor: null,
      records: initialRecords,
    })
  );
  lsFull.setItem(`${STORAGE_PREFIX}${getScopedStorageKey('playlog_gap_v1', aliceScope)}`, 'true');
  let blockScoresOnly = false;
  const aliceScoresKey = `${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`;
  const lsProxy = {
    get length() { return lsFull.length; },
    key: (i) => lsFull.key(i),
    getItem: (k) => lsFull.getItem(k),
    setItem: (k, v) => {
      if (blockScoresOnly && k === aliceScoresKey) throw new Error('QuotaExceededError');
      lsFull.setItem(k, v);
    },
    removeItem: (k) => lsFull.removeItem(k),
  };
  const sQuota = createSandbox({
    ls: lsProxy,
    playerName: 'Alice',
    parseImpl: (html) => {
      if (html === 'HOME_ALICE') return makeFakeDoc({ playerName: 'Alice', officialRating: 290 });
      if (html === 'VALID_MASTER') {
        return makeFakeDoc({
          scoreListRows: [
            makeGenreHeaderRow('POPS'),
            makeScoreListRow({ songName: 'KeepMeMaster', achievement: 100.5, idx: 'idx_keep' }),
          ],
        });
      }
      if (html === 'VALID_EXPERT') {
        return makeFakeDoc({
          scoreListRows: [
            makeGenreHeaderRow('POPS'),
            makeScoreListRow({ songName: 'KeepMeExpert', achievement: 100.5, idx: 'idx_exp' }),
          ],
        });
      }
      return makeFakeDoc({ scoreListRows: [], playlogRows: [] });
    },
    fetchImpl: async (url) => {
      const u = String(url);
      if (u === '/maimai-mobile/home/') return { ok: true, text: async () => 'HOME_ALICE' };
      if (u.includes('diff=3')) return { ok: true, text: async () => 'VALID_MASTER' };
      if (u.includes('diff=2')) return { ok: true, text: async () => 'VALID_EXPERT' };
      return { ok: true, text: async () => 'EMPTY_VALID' };
    },
  });
  const totalBeforeQuota = JSON.parse(lsFull.getItem(aliceScoresKey)).summary.total;
  await sQuota.nodes.get('fab').onclick();
  const totalAfterOpen = JSON.parse(lsFull.getItem(`${STORAGE_PREFIX}boot_meta_v2`)).total;
  assert.ok(totalAfterOpen >= totalBeforeQuota);
  blockScoresOnly = true;
  await sQuota.nodes.get('btn-fetch').onclick();
  assert.match(sQuota.htmlById.get('body'), /寫入 localStorage 失敗/);
  assert.doesNotMatch(sQuota.htmlById.get('body'), /已完整同步/);
  assert.equal(JSON.parse(lsFull.getItem(`${STORAGE_PREFIX}boot_meta_v2`)).total, totalAfterOpen);
  assert.equal(lsFull.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('playlog_gap_v1', aliceScope)}`), 'true');

  // E. 表格模式超過 400 張（480 張）：第 3 頁 (201–300) 按「載入更多 (+100)」必須擴展至 201–400 而不跳回 1–200
  const lsBig = makeMemoryLocalStorage();
  const bigSongs = [];
  const bigRecs = [];
  for (let i = 1; i <= 480; i++) {
    const name = `PaginatedSong_${i}`;
    bigSongs.push({ debut: 25, name, genre: 'POPS', dx: 1, lv: [5, 8, 11, 13.0] });
    bigRecs.push({
      songName: name,
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 100.0 - i * 0.001,
      fcap: null,
      sync: null,
      dxscore: null,
    });
  }
  lsBig.setItem(
    `${STORAGE_PREFIX}boot_meta_v2`,
    JSON.stringify({ total: 10000, showPageConstants: false, activePlayerScope: aliceScope, region: 'intl', gameVer: 27 })
  );
  lsBig.setItem(`${STORAGE_PREFIX}prefs`, JSON.stringify({ viewMode: 'table', showPageConstants: false }));
  lsBig.setItem(
    `${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`,
    JSON.stringify({ region: 'intl', gameVer: 27, profile: { playerName: 'Alice' }, records: bigRecs })
  );
  lsBig.setItem(
    `${STORAGE_PREFIX}src_bundle_intl_v1`,
    JSON.stringify({ expireAt: Date.now() + 86400000, data: { source: 'bundle', region: 'intl', songs: bigSongs } })
  );
  const sBig = createSandbox({
    ls: lsBig,
    playerName: 'Alice',
    parseImpl: () => makeFakeDoc(),
    fetchImpl: async () => ({ ok: false, status: 500 }),
  });
  await sBig.nodes.get('fab').onclick();
  sBig.nodes.get('tab:all').onclick();
  assert.match(sBig.htmlById.get('results-area'), /顯示第 <b>1–100<\/b> \/ 共 <b>480<\/b> 張/);
  sBig.nodes.get('btn-tbl-next').onclick();
  sBig.nodes.get('btn-tbl-next').onclick();
  assert.match(sBig.htmlById.get('results-area'), /顯示第 <b>201–300<\/b> \/ 共 <b>480<\/b> 張/);
  sBig.nodes.get('body').scrollTop = 320;
  sBig.nodes.get('btn-tbl-more').onclick();
  assert.match(sBig.htmlById.get('results-area'), /顯示第 <b>201–400<\/b> \/ 共 <b>480<\/b> 張/);
  assert.match(sBig.htmlById.get('results-area'), /PaginatedSong_201/);
  assert.match(sBig.htmlById.get('results-area'), /PaginatedSong_400/);
  assert.equal(sBig.nodes.get('body').scrollTop, 320);
  sBig.nodes.get('btn-tbl-all').onclick();
  assert.match(sBig.htmlById.get('results-area'), /顯示第 <b>1–480<\/b> \/ 共 <b>480<\/b> 張/);
  assert.match(sBig.htmlById.get('results-area'), /PaginatedSong_480/);
});

test('[v2.0.2 P0 #1] friend cards are ignored for identity, unknown identity blocks read/write, and stale tab detects home switch', async () => {
  // 1. /maimai-mobile/friend/ 與好友卡片 .name_block 不得用於識別本人
  const friendCard = {
    parentElement: {
      parentElement: null,
      querySelector: (s) => (s === 'img.friend_favorite_icon' ? {} : null),
    },
    closest: (sel) => (sel.includes('friend_block') ? {} : null),
    textContent: 'FriendOne',
  };
  const friendDoc = {
    querySelector: (s) => (s === '.name_block' ? friendCard : null),
    querySelectorAll: (s) => (s === '.name_block' ? [friendCard] : []),
  };
  assert.equal(extractProfileFromDoc(friendDoc, '/maimai-mobile/friend/').playerName, null);
  assert.equal(extractProfileFromDoc(friendDoc, '/maimai-mobile/home/').playerName, null);

  // 2. 沙箱驗證 unknown identity 與 stale tab A -> home B 與 same-name rating 落差確認
  const code = fs.readFileSync(path.join(ROOT, 'maimai-b50-private.user.js'), 'utf8');
  const aliceScope = buildPlayerScopeKey('intl', { playerName: 'PlayerA' });
  const ls = makeMemoryLocalStorage();
  const baseRecords = Array.from({ length: 35 }, (_, i) => ({
    songName: `S${i}`,
    genre: 'POPS',
    chartType: ChartType.DX,
    difficulty: Difficulty.MASTER,
    achievement: 99,
    fcap: null,
    sync: null,
    dxscore: null,
    idx: `i${i}`,
  }));
  ls.setItem(
    `${STORAGE_PREFIX}boot_meta_v2`,
    JSON.stringify({ total: 9464, showPageConstants: false, activePlayerScope: aliceScope, region: 'intl', gameVer: 27 })
  );
  ls.setItem(
    `${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`,
    JSON.stringify({
      region: 'intl',
      gameVer: 27,
      profile: { playerName: 'PlayerA', officialRating: 9464 },
      summary: { total: 9464 },
      timestamp: Date.now() - 10000,
      playlogCursor: null,
      records: baseRecords,
    })
  );
  ls.setItem(
    `${STORAGE_PREFIX}src_bundle_intl_v1`,
    JSON.stringify({
      expireAt: Date.now() + 86400000,
      data: {
        source: 'bundle',
        region: 'intl',
        songs: baseRecords.map((r) => ({ debut: 25, name: r.songName, genre: 'POPS', dx: 1, lv: [5, 8, 11, 13.0] })),
      },
    })
  );

  const runUi = ({ domName, domRating = 9464, homeName, homeRating = 9464, pathname = '/maimai-mobile/home/' }) => {
    const nodes = new Map();
    const htmlById = new Map();
    let homeFetchCount = 0;
    const mkEl = (tag) => ({
      tagName: String(tag || 'DIV').toUpperCase(),
      id: '',
      textContent: '',
      className: '',
      style: {},
      dataset: {},
      children: [],
      _html: '',
      onclick: null,
      get innerHTML() { return this._html; },
      set innerHTML(v) {
        this._html = String(v);
        if (this.id) htmlById.set(this.id, this._html);
        for (const m of this._html.matchAll(/<button[^>]*id="([^"]+)"/g)) {
          if (!nodes.has(m[1])) {
            const b = mkEl('BUTTON');
            b.id = m[1];
            nodes.set(m[1], b);
          }
        }
      },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      addEventListener() {},
      appendChild(c) { return c; },
      querySelectorAll: () => [],
      attachShadow() {
        const reg = (id) => {
          const n = mkEl('DIV');
          n.id = id;
          nodes.set(id, n);
          return n;
        };
        ['header', 'db-bar', 'body', 'detail-backdrop', 'detail-card', 'poster-backdrop', 'poster-card', 'backdrop', 'modal', 'fab', 'fab-rt', 'toast', 'results-area'].forEach(reg);
        return { innerHTML: '', appendChild() {}, getElementById: (id) => (nodes.has(id) ? nodes.get(id) : reg(id)) };
      },
    });
    const fakeDoc = makeFakeDoc({ playerName: domName, officialRating: domRating, gameVer: 27 });
    fakeDoc.body = mkEl('body');
    fakeDoc.head = mkEl('head');
    fakeDoc.createElement = mkEl;
    fakeDoc.getElementById = () => null;
    fakeDoc.addEventListener = () => {};
    const sandbox = {
      console,
      setTimeout: (fn, ms) => { if (ms <= 500) queueMicrotask(fn); return 1; },
      clearTimeout: () => {},
      DOMParser: class {
        parseFromString(html) {
          if (html === 'HOME') return makeFakeDoc({ playerName: homeName, officialRating: homeRating });
          return makeFakeDoc({ scoreListRows: [], playlogRows: [] });
        }
      },
      fetch: async (url) => {
        if (url === '/maimai-mobile/home/') {
          homeFetchCount++;
          return { ok: true, text: async () => 'HOME' };
        }
        return { ok: true, text: async () => 'EMPTY' };
      },
      location: { origin: 'https://maimaidx-eng.com', pathname, search: '' },
      localStorage: ls,
      document: fakeDoc,
      addEventListener() {},
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.top = sandbox;
    vm.runInNewContext(code, sandbox);
    return { nodes, htmlById, getHomeFetches: () => homeFetchCount };
  };

  // unknown identity
  const u = runUi({ domName: null, domRating: null, homeName: null, homeRating: null, pathname: '/maimai-mobile/record/musicDetail/?idx=i0' });
  await u.nodes.get('fab').onclick();
  assert.doesNotMatch(u.htmlById.get('body'), /id="btn-exp-json"/);
  assert.doesNotMatch(u.htmlById.get('body'), /同公式完全一致/);
  await u.nodes.get('btn-fetch').onclick();
  assert.equal(u.getHomeFetches(), 1);
  assert.equal(JSON.parse(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`)).records[0].achievement, 99);

  // stale tab A -> home B
  const s = runUi({ domName: 'PlayerA', domRating: 9464, homeName: 'PlayerB', homeRating: 1234 });
  await s.nodes.get('fab').onclick();
  await s.nodes.get('btn-fetch').onclick();
  assert.equal(s.getHomeFetches(), 1);
  assert.match(s.htmlById.get('body'), /登入帳號已變更/);
  assert.equal(JSON.parse(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`)).records.length, 35);

  // same name rating mismatch -> prompts confirmation, does not expose/export until confirmed
  const sn = runUi({ domName: 'PlayerA', domRating: 1234, homeName: 'PlayerA', homeRating: 1234 });
  await sn.nodes.get('fab').onclick();
  assert.match(sn.htmlById.get('body'), /id="btn-confirm-identity"/);
  assert.match(sn.htmlById.get('body'), /id="btn-new-local-profile"/);
  assert.doesNotMatch(sn.htmlById.get('body'), /id="btn-exp-json"/);
  assert.equal(JSON.parse(ls.getItem(`${STORAGE_PREFIX}${getScopedStorageKey('scores', aliceScope)}`)).records.length, 35);
});

test('[v2.0.2 P0 #2 & #14] persisted clear_gen_v1 blocks cross-tab write-back, and cover session cancels export / disables third-party live', async () => {
  const ls = makeMemoryLocalStorage();
  const idb = makeFakeIndexedDb();

  await withGlobals(
    {
      localStorage: ls,
      indexedDB: idb,
      createImageBitmap: async () => ({ width: 64, height: 64, close() {} }),
    },
    async () => {
      // 1. 跨分頁 clear_gen_v1：Tab 1 捕獲 epoch=0，Tab 2 清除並遞增至 1，Tab 1 寫入必須被擋
      const tab1Epoch = getCacheEpoch();
      lsSet('scores__p_test', { records: [{ songName: 'Old' }] }, tab1Epoch);
      const nextGen = bumpCacheEpoch({ persist: true });
      lsRemoveByPrefix({ preserveClearGen: true });
      assert.equal(readPersistedClearGen(), nextGen);
      assert.equal(lsSet('scores__p_test', { records: [{ songName: 'Stale' }] }, tab1Epoch), false);
      assert.equal(lsGet('scores__p_test'), null);

      // 2. 匯出途中清除封面快取：共用同一個 session，剩餘項目不得再發請求或寫入 IDB
      let fetchCalls = 0;
      const resolvers = [];
      globalThis.fetch = (url, opts) => {
        fetchCalls++;
        return new Promise((resolve) => {
          const done = () =>
            resolve({
              ok: true,
              blob: async () => new Blob([new Uint8Array(128)], { type: 'image/png' }),
            });
          if (opts?.signal) {
            opts.signal.addEventListener('abort', () => resolve({ ok: false }));
          }
          resolvers.push(done);
        });
      };

      const entries = Array.from({ length: 6 }, (_, i) => ({
        key: `k${i}`,
        coverUrls: { primary: `https://otoge-db.net/maimai/jacket/c${i}.png` },
      }));
      const clearSession = createCoverLoadSession({ allowThirdParty: true });
      const clearPool = loadImagesPool(entries, 2, null, { session: clearSession });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(fetchCalls, 2);
      await clearCoverCache();
      clearSession.cancel();
      resolvers.splice(0).forEach((fn) => fn());
      await clearPool;
      assert.equal(fetchCalls, 2);
      assert.equal(idb._store.size, 0);

      // 3. 匯出途中關閉第三方封面：剩餘項目立即改為佔位符（null），不再排新請求
      fetchCalls = 0;
      let allowTp = true;
      const tpSession = createCoverLoadSession({ isThirdPartyAllowed: () => allowTp });
      const tpPool = loadImagesPool(entries, 2, null, { session: tpSession });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(fetchCalls, 2);
      allowTp = false;
      resolvers.splice(0).forEach((fn) => fn());
      const resMap = await tpPool;
      assert.equal(fetchCalls, 2);
      for (let i = 0; i < 6; i++) {
        assert.equal(resMap.get(`k${i}`), null);
      }
      assert.equal(idb._store.size, 0);
    }
  );
});

test('[v2.0.2 P0 #3] validateFullSyncSnapshot blocks 35->1 and 35->0 drops while allowing legitimately empty difficulties', () => {
  const mk = (n, diff = Difficulty.MASTER) =>
    Array.from({ length: n }, (_, i) => ({
      songName: `Song_${diff}_${i}`,
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: diff,
      achievement: 99,
    }));

  // 35 -> 1 MASTER（有效 HTML 框架但殘缺）
  const drop35to1 = validateFullSyncSnapshot({
    oldRecords: mk(35, Difficulty.MASTER),
    newRecords: mk(1, Difficulty.MASTER),
    officialRating: 9464,
    newRatingTotal: 286,
  });
  assert.equal(drop35to1.ok, false);
  assert.equal(drop35to1.allowForceOverride, true);
  assert.equal(drop35to1.missingTotal, 34);

  // 35 -> 0 MASTER
  const drop35to0 = validateFullSyncSnapshot({
    oldRecords: mk(35, Difficulty.MASTER),
    newRecords: mk(1, Difficulty.EXPERT),
    officialRating: 9464,
    newRatingTotal: 200,
  });
  assert.equal(drop35to0.ok, false);
  assert.match(drop35to0.reason, /MASTER/);

  // 正常無成績難度（Re:MASTER 0 -> 0，MASTER 35 -> 35）
  const emptyOk = validateFullSyncSnapshot({
    oldRecords: mk(35, Difficulty.MASTER),
    newRecords: mk(35, Difficulty.MASTER),
    officialRating: 9464,
    newRatingTotal: 9464,
  });
  assert.equal(emptyOk.ok, true);

  // 少量合理刪曲（35 -> 33，公式分接近）
  const smallRemovalOk = validateFullSyncSnapshot({
    oldRecords: mk(35, Difficulty.MASTER),
    newRecords: mk(33, Difficulty.MASTER),
    officialRating: 9400,
    newRatingTotal: 9380,
  });
  assert.equal(smallRemovalOk.ok, true);
});

