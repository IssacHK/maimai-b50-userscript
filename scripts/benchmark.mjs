#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LATEST_DB_VERSION } from '../src/constants.mjs';
import {
  SongDatabase,
  decorateDxrMetaWithSearchIndex,
} from '../src/db.mjs';
import { analyzeRating, matchesSongQuery } from '../src/rating.mjs';
import {
  buildLevelBoardData,
  computeTagStats,
  matchPlateRecords,
} from '../src/stats.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');

function ms(start) {
  return (performance.now() - start).toFixed(3);
}

const manifest = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'manifest.v1.json'), 'utf8'));
const songsRaw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'songs-intl.v1.json'), 'utf8'));
const dxrMetaRaw = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dxr-meta.v1.json'), 'utf8'));
const dxrMeta = decorateDxrMetaWithSearchIndex(dxrMetaRaw);

const db = new SongDatabase(LATEST_DB_VERSION, 'intl');
for (const s of songsRaw.songs) db.insertOrUpdateSong(s);

const records = [];
for (const s of db.dxMap.values()) {
  if (s.lv[3] > 0) {
    records.push({
      songName: s.name,
      genre: s.genre,
      chartType: s.dx,
      difficulty: 3,
      achievement: 99.5 + (records.length % 100) * 0.01,
      fcap: records.length % 7 === 0 ? 'AP' : 'FC',
      sync: 'FS',
      dxscore: { player: 940, max: 1000, ratio: 0.94 },
    });
  }
}

console.log('=== Real Local Benchmark (no fabricated numbers) ===');
console.log(
  `Bundle compression (single INTL region): upstream raw ${manifest.rawUpstreamBytes} B -> ` +
    `songsIntl ${manifest.compiledBytes.songsIntl} B, dxrMeta ${manifest.compiledBytes.dxrMeta} B, arcades ${manifest.compiledBytes.arcades} B`
);

const tAnalyze = performance.now();
const rating = analyzeRating(db, records, 'intl', LATEST_DB_VERSION, '');
const analyzeColdMs = ms(tAnalyze);

const tUnplayed = performance.now();
void rating.unplayedNewCandidates;
void rating.unplayedOldCandidates;
const unplayedLazyMs = ms(tUnplayed);

const allRecs = rating.allRecords;
const tBoard1 = performance.now();
buildLevelBoardData(db, allRecs, 'intl', LATEST_DB_VERSION, '14');
const boardColdMs = ms(tBoard1);

const tBoard2 = performance.now();
buildLevelBoardData(db, allRecs, 'intl', LATEST_DB_VERSION, '14');
const boardWarmMs = ms(tBoard2);

const tPlate1 = performance.now();
matchPlateRecords(db, allRecs, 'intl', LATEST_DB_VERSION, '26');
const plateColdMs = ms(tPlate1);

const tPlate2 = performance.now();
matchPlateRecords(db, allRecs, 'intl', LATEST_DB_VERSION, '26');
const plateWarmMs = ms(tPlate2);

const tTags1 = performance.now();
computeTagStats(allRecs, dxrMeta);
const tagsColdMs = ms(tTags1);

const tTags2 = performance.now();
computeTagStats(allRecs, dxrMeta);
const tagsWarmMs = ms(tTags2);

const queries = ['ppp', '白王', 't+', 'oshama', 'end'];
const tSearch = performance.now();
let hits = 0;
for (const q of queries) {
  for (const r of allRecs) {
    if (matchesSongQuery(r, q, dxrMeta)) hits++;
  }
}
const searchMs = ms(tSearch);

console.log(`Records tested: ${records.length}`);
console.log(`analyzeRating (zero-clone overlay, unplayed deferred): ${analyzeColdMs} ms`);
console.log(`unplayed candidates (lazy first access): ${unplayedLazyMs} ms`);
console.log(`LEVEL 14 board: cold ${boardColdMs} ms -> memoized ${boardWarmMs} ms`);
console.log(`Plate 26: cold ${plateColdMs} ms -> memoized ${plateWarmMs} ms`);
console.log(`Tag stats: cold ${tagsColdMs} ms -> memoized ${tagsWarmMs} ms`);
console.log(`Pre-indexed alias search (${queries.length} queries x ${allRecs.length} charts): ${searchMs} ms (${hits} hits)`);
