import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { ChartType, Difficulty, LATEST_DB_VERSION } from '../src/constants.mjs';
import {
  SongDatabase,
  createDbOverlay,
  decorateDxrMetaWithSearchIndex,
} from '../src/db.mjs';
import {
  mergePlaylogsIntoState,
  mergeScorePageIntoRecords,
  verifyDeltaConsistency,
} from '../src/delta-sync.mjs';
import { analyzeRating, matchesSongQuery } from '../src/rating.mjs';
import {
  buildLevelBoardData,
  computeDxStarStats,
  computeLevelRankMatrix,
  computeTagStats,
  matchPlateRecords,
} from '../src/stats.mjs';
import {
  getRating,
  getSongKey,
  indexArcadeVenues,
  parseMaimaiPlayDate,
} from '../src/utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');

function loadRealDb(region = 'intl') {
  const file = region === 'jp' ? 'songs-jp.v1.json' : 'songs-intl.v1.json';
  const raw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
  const db = new SongDatabase(LATEST_DB_VERSION, region);
  for (const s of raw.songs) db.insertOrUpdateSong(s);
  return { db, raw };
}

test('precompiled data bundles exist and pass schema checks', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'manifest.v1.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.ok(manifest.counts.songsIntl > 1000);
  assert.ok(manifest.counts.songsJp > 1000);
  assert.ok(manifest.counts.sheetsWithMeta > 1000);
  assert.ok(manifest.counts.arcadeVenues > 1000);

  const intl = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'songs-intl.v1.json'), 'utf8'));
  assert.equal(intl.region, 'intl');
  assert.equal(intl.songs.length, manifest.counts.songsIntl);

  const dxrMeta = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dxr-meta.v1.json'), 'utf8'));
  assert.ok(dxrMeta.sheetMeta && dxrMeta.tags && dxrMeta.aliasesBySong);

  const arcades = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'arcades.v1.json'), 'utf8'));
  assert.equal(arcades.venues.length, manifest.counts.arcadeVenues);
  const indexed = indexArcadeVenues(arcades.venues);
  assert.ok(indexed.some((v) => v.c === 'HK' && /旺角|觀塘|尖沙咀/.test(v._loc.displayName)));
});

test('createDbOverlay overrides without mutating baseDb and supports brand-new songs', () => {
  const { db } = loadRealDb('intl');
  const firstSong = db.dxMap.values().next().value;
  assert.ok(firstSong);
  const origLv = firstSong.lv[Difficulty.MASTER];

  const ovText = [
    `${firstSong.name}##dx##mas##14.9`,
    'BRAND_NEW_TEST_SONG##dx##mas##14.3',
  ].join('\n');
  const { db: overlay, overrideKeys } = createDbOverlay(db, ovText);

  assert.equal(
    overlay.getSongProperties(firstSong.name, firstSong.genre, ChartType.DX).lv[Difficulty.MASTER],
    14.9
  );
  // 確認原始 baseDb 完全未被污染
  assert.equal(
    db.getSongProperties(firstSong.name, firstSong.genre, ChartType.DX).lv[Difficulty.MASTER],
    origLv
  );
  assert.equal(
    overlay.getSongProperties('BRAND_NEW_TEST_SONG', '', ChartType.DX).lv[Difficulty.MASTER],
    14.3
  );
  assert.equal(db.getSongProperties('BRAND_NEW_TEST_SONG', '', ChartType.DX), null);
  assert.equal(overrideKeys.size, 2);
});

test('analyzeRating computes exact B15/B35 sums, AP+1, Link disambiguation, and lazy candidates', () => {
  const db = new SongDatabase(27, 'intl');
  db.insertOrUpdateSong({ name: 'Link', genre: 'maimai', dx: ChartType.STANDARD, debut: 0, lv: [4, 7, 10, 13.0, 0] });
  db.insertOrUpdateSong({ name: 'Link', genre: 'niconico', dx: ChartType.STANDARD, debut: 2, lv: [4, 7, 10, 12.5, 0] });
  db.insertOrUpdateSong({ name: 'NewSongA', genre: 'POPS', dx: ChartType.DX, debut: 27, lv: [5, 8, 11, 14.0, 0] });
  db.insertOrUpdateSong({ name: 'NewSongUnplayed', genre: 'POPS', dx: ChartType.DX, debut: 26, lv: [5, 8, 11, 14.2, 0] });

  const records = [
    { songName: 'Link', genre: 'maimai', chartType: ChartType.STANDARD, difficulty: 3, achievement: 100.5, fcap: 'AP', sync: 'FS', dxscore: { player: 98, max: 100, ratio: 0.98 } },
    { songName: 'Link', genre: 'niconico', chartType: ChartType.STANDARD, difficulty: 3, achievement: 100.0, fcap: 'FC', sync: null, dxscore: null },
    { songName: 'NewSongA', genre: 'POPS', chartType: ChartType.DX, difficulty: 3, achievement: 100.5, fcap: 'AP+', sync: 'FSD', dxscore: { player: 100, max: 100, ratio: 1.0 } },
  ];

  const data = analyzeRating(db, records, 'intl', 27, '');
  const expectedLinkOrg = Math.floor(getRating(13.0, 100.5)) + 1; // AP+1 on v27
  const expectedLinkNico = Math.floor(getRating(12.5, 100.0));
  const expectedNewA = Math.floor(getRating(14.0, 100.5)) + 1;

  assert.equal(data.oldSum, expectedLinkOrg + expectedLinkNico);
  assert.equal(data.newSum, expectedNewA);
  assert.equal(data.total, data.oldSum + data.newSum);
  assert.equal(data.unplayedNewCandidates.some((r) => r.songName === 'NewSongUnplayed'), true);
});

test('mergePlaylogsIntoState performs lossless max-merge, idempotent play-count increment, and gap detection', () => {
  const kExisting = getSongKey('SongA', 'POPS', ChartType.DX, Difficulty.MASTER);
  const existing = [
    {
      _key: kExisting,
      songName: 'SongA',
      genre: 'POPS',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 99.8,
      fcap: 'FC',
      sync: 'FS',
      dxscore: { player: 900, max: 1000, ratio: 0.9 },
      idx: 'abc123',
      source: 'scoreList',
    },
  ];
  const playCounts = {
    byKey: { [kExisting]: [10, '2026/12/20 18:00'] },
    byIdx: { abc123: parseMaimaiPlayDate('2026/12/20 18:05') },
  };
  const lastCursor = {
    latestPlayTs: parseMaimaiPlayDate('2026/12/20 18:00'),
    seenFingerprints: ['2026/12/20 18:00|SongA [DX] 3|99.8000|900'],
  };
  const logs = [
    {
      key: getSongKey('SongB', '', ChartType.DX, Difficulty.MASTER),
      songName: 'SongB',
      genre: '',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 100.5,
      isNewRecord: true,
      fcap: 'AP',
      sync: 'FSD',
      dxscore: { player: 950, max: 1000, ratio: 0.95 },
      playDateStr: '2026/12/25 16:40',
      playTs: parseMaimaiPlayDate('2026/12/25 16:40'),
      fingerprint: '2026/12/25 16:40|SongB [DX] 3|100.5000|950',
    },
    {
      key: kExisting,
      songName: 'SongA',
      genre: '',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 99.1, // 低於原本 99.8，唔可以覆蓋退步
      isNewRecord: false,
      fcap: 'FC+', // 高於原本 FC，要升級
      sync: null, // 空值唔可以清走原本 FS
      dxscore: { player: 920, max: 1000, ratio: 0.92 }, // 高於原本 900，要升級
      playDateStr: '2026/12/25 16:30',
      playTs: parseMaimaiPlayDate('2026/12/25 16:30'),
      fingerprint: '2026/12/25 16:30|SongA [DX] 3|99.1000|920',
    },
  ];

  const m1 = mergePlaylogsIntoState({
    existingRecords: existing,
    playlogs: logs,
    lastCursor,
    playCounts,
  });

  const recA = m1.records.find((r) => r.songName === 'SongA');
  const recB = m1.records.find((r) => r.songName === 'SongB');
  assert.equal(recA.achievement, 99.8);
  assert.equal(recA.fcap, 'FC+');
  assert.equal(recA.sync, 'FS');
  assert.equal(recA.dxscore.player, 920);
  assert.equal(recA.idx, 'abc123');
  assert.equal(playCounts.byKey[kExisting][0], 11);
  assert.equal(playCounts.byKey[recB._key][0], 1);
  assert.equal(m1.hasPlaylogGap, false);

  // 重覆執行同一批 playlog，必須完全冪等（遊玩次數唔可以重複 +1）
  const m2 = mergePlaylogsIntoState({
    existingRecords: m1.records,
    playlogs: logs,
    lastCursor: m1.nextCursor,
    playCounts,
  });
  assert.equal(m2.changed, false);
  assert.equal(playCounts.byKey[kExisting][0], 11);
  assert.equal(playCounts.byKey[recB._key][0], 1);

  // 模擬 50 場斷層
  const fiftyNew = Array.from({ length: 50 }, (_, i) => ({
    key: kExisting,
    songName: 'SongA',
    genre: '',
    chartType: ChartType.DX,
    difficulty: Difficulty.MASTER,
    achievement: 99.0,
    fcap: null,
    sync: null,
    dxscore: null,
    playDateStr: `2026/12/25 17:${String(59 - i).padStart(2, '0')}`,
    playTs: parseMaimaiPlayDate(`2026/12/25 17:${String(59 - i).padStart(2, '0')}`),
    fingerprint: `gap-${i}`,
  }));
  const mGap = mergePlaylogsIntoState({
    existingRecords: existing,
    playlogs: fiftyNew,
    lastCursor,
  });
  assert.equal(mGap.hasPlaylogGap, true);
  assert.equal(
    verifyDeltaConsistency({ ratingData: { total: 15000, estimatedCount: 0, unknownFcapTargetCount: 0 }, officialRating: 15000, hasPlaylogGap: true }).ok,
    false
  );
  assert.equal(
    verifyDeltaConsistency({ ratingData: { total: 15000, estimatedCount: 0, unknownFcapTargetCount: 0 }, officialRating: 15005, hasPlaylogGap: false }).ok,
    false
  );
  assert.equal(
    verifyDeltaConsistency({ ratingData: { total: 15000, estimatedCount: 0, unknownFcapTargetCount: 0 }, officialRating: 15000, hasPlaylogGap: false }).ok,
    true
  );

  // 測試單頁成績補齊 genre 與 idx
  const pageMerged = mergeScorePageIntoRecords(m1.records, [
    {
      songName: 'SongB',
      genre: 'niconico',
      chartType: ChartType.DX,
      difficulty: Difficulty.MASTER,
      achievement: 100.5,
      fcap: 'AP',
      sync: 'FSD',
      dxscore: { player: 950, max: 1000, ratio: 0.95 },
      idx: 'songb_idx',
    },
  ]);
  const updatedB = pageMerged.records.find((r) => r.songName === 'SongB');
  assert.equal(updatedB.genre, 'niconico');
  assert.equal(updatedB.idx, 'songb_idx');
});

test('stats memoization returns cached objects and pre-indexed alias search matches correctly', () => {
  const { db } = loadRealDb('intl');
  const dxrMeta = decorateDxrMetaWithSearchIndex(
    JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dxr-meta.v1.json'), 'utf8'))
  );
  const sampleRecs = [];
  for (const s of db.dxMap.values()) {
    if (s.lv[3] > 0) {
      sampleRecs.push({
        songName: s.name,
        genre: s.genre,
        chartType: s.dx,
        difficulty: 3,
        level: Math.abs(s.lv[3]),
        achievement: 100.2,
        fcap: 'FC',
        sync: 'FS',
        dxscore: { player: 950, max: 1000, ratio: 0.95 },
      });
    }
    if (sampleRecs.length >= 120) break;
  }

  const b1 = buildLevelBoardData(db, sampleRecs, 'intl', LATEST_DB_VERSION, '14');
  const b2 = buildLevelBoardData(db, sampleRecs, 'intl', LATEST_DB_VERSION, '14');
  assert.equal(b1, b2); // WeakMap cache hit

  const p1 = matchPlateRecords(db, sampleRecs, 'intl', LATEST_DB_VERSION, '26');
  const p2 = matchPlateRecords(db, sampleRecs, 'intl', LATEST_DB_VERSION, '26');
  assert.equal(p1, p2);

  const m1 = computeLevelRankMatrix(db, sampleRecs, 'intl', LATEST_DB_VERSION, false);
  const m2 = computeLevelRankMatrix(db, sampleRecs, 'intl', LATEST_DB_VERSION, false);
  assert.equal(m1, m2);

  const d1 = computeDxStarStats(sampleRecs);
  const d2 = computeDxStarStats(sampleRecs);
  assert.equal(d1, d2);

  const t1 = computeTagStats(sampleRecs, dxrMeta);
  const t2 = computeTagStats(sampleRecs, dxrMeta);
  assert.equal(t1, t2);

  const songWithAlias = Object.keys(dxrMeta.aliasesBySong).find((k) => dxrMeta.aliasesBySong[k].length > 0);
  const aliasStr = dxrMeta.aliasesBySong[songWithAlias][0].toLowerCase();
  assert.equal(matchesSongQuery({ songName: songWithAlias }, aliasStr, dxrMeta), true);
  assert.equal(matchesSongQuery({ songName: songWithAlias }, '___no_match_xyz___', dxrMeta), false);
});

test('bundled userscript satisfies @grant none, valid syntax, and lazy boot reads only boot_meta_v2', () => {
  const code = fs.readFileSync(path.join(ROOT, 'maimai-b50-private.user.js'), 'utf8');
  assert.match(code, /@version\s+2\.0\.0/);
  assert.match(code, /@grant\s+none/);
  new vm.Script(code, { filename: 'maimai-b50-private.user.js' });

  const readKeys = [];
  const lsStore = new Map([
    ['mai_b50_private_v1_boot_meta_v2', JSON.stringify({ total: 15800, showPageConstants: true, dbSource: 'auto', region: 'intl', gameVer: 27 })],
    ['mai_b50_private_v1_scores', JSON.stringify({ records: [{ songName: 'Huge' }], summary: { total: 15800 } })],
    ['mai_b50_private_v1_src_dxr_meta_v1', '{}'],
    ['mai_b50_private_v1_arcades_v1', '{}'],
  ]);
  const makeEl = (tag) => {
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      textContent: '',
      innerHTML: '',
      className: '',
      style: {},
      dataset: {},
      children,
      classList: {
        add() {},
        remove() {},
        toggle() {},
        contains() { return false; },
      },
      addEventListener() {},
      appendChild(c) { children.push(c); return c; },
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
    };
    return el;
  };
  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    location: { origin: 'https://maimaidx-eng.com', pathname: '/maimai-mobile/home/', search: '' },
    localStorage: {
      get length() { return lsStore.size; },
      getItem(k) { readKeys.push(k); return lsStore.get(k) ?? null; },
      setItem(k, v) { lsStore.set(k, v); },
      removeItem(k) { lsStore.delete(k); },
    },
    document: {
      body: makeEl('body'),
      head: makeEl('head'),
      createElement: makeEl,
      getElementById: () => null,
      addEventListener() {},
    },
    addEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = sandbox;

  vm.runInNewContext(code, sandbox);

  // 驗證開頁同步啟動階段只讀取 <200B 的 boot_meta_v2，完全零反序列化大 JSON 快取
  assert.deepEqual(readKeys, ['mai_b50_private_v1_boot_meta_v2']);
});
