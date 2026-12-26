#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DXRATING_API_URL,
  DXRATING_ARCADES_URL,
  DXRATING_GITHUB_URL,
  LATEST_DB_VERSION,
  MAGIC_URLS,
  MAI_TOOLS_BASE_URL,
  OTOGE_DB_URLS,
} from '../src/constants.mjs';
import {
  buildMergedSongBundle,
  extractArcades,
  extractDxrMeta,
  fetchJsonSafe,
} from '../src/db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');

const OTOGE_DB_FALLBACK_URLS = {
  intl: 'https://otoge-db.net/maimai/data/music-ex-intl.json',
  jp: 'https://otoge-db.net/maimai/data/music-ex.json',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithRetry(urls, { returnMeta = false, retries = 3, baseDelayMs = 1500, label = '' } = {}) {
  const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
  let lastErr = null;
  for (const url of list) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        return await fetchJsonSafe(url, returnMeta);
      } catch (err) {
        lastErr = new Error(`${label || url} (${url}) attempt ${attempt}/${retries} failed: ${err.message}`);
        console.warn(`[build-static-data] ${lastErr.message}`);
        if (attempt < retries) {
          await sleep(baseDelayMs * attempt);
        }
      }
    }
  }
  throw lastErr || new Error(`Failed to fetch ${label}`);
}

function sha256Short(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 16);
}

async function main() {
  const t0 = performance.now();
  console.log('[build-static-data] Fetching upstream maimai datasets in parallel...');

  const [
    magicRes,
    regionInfoIntl,
    regionInfoJp,
    dxrRaw,
    otogeIntlRaw,
    otogeJpRaw,
    arcadesRaw,
  ] = await Promise.all([
    fetchWithRetry(MAGIC_URLS[LATEST_DB_VERSION], { returnMeta: true, label: 'magic.json' }),
    fetchWithRetry(`${MAI_TOOLS_BASE_URL}/data/song-info/intl.json`, { label: 'song-info/intl' }),
    fetchWithRetry(`${MAI_TOOLS_BASE_URL}/data/song-info/jp.json`, { label: 'song-info/jp' }),
    fetchWithRetry([DXRATING_API_URL, DXRATING_GITHUB_URL], { label: 'dxrating-dxdata' }),
    fetchWithRetry([OTOGE_DB_URLS.intl, OTOGE_DB_FALLBACK_URLS.intl], { label: 'otoge-db/intl' }),
    fetchWithRetry([OTOGE_DB_URLS.jp, OTOGE_DB_FALLBACK_URLS.jp], { label: 'otoge-db/jp' }),
    fetchWithRetry(DXRATING_ARCADES_URL, { label: 'dxrating-arcades' }),
  ]);

  const rawBytesTotal =
    JSON.stringify(magicRes.data).length +
    JSON.stringify(regionInfoIntl).length +
    JSON.stringify(regionInfoJp).length +
    JSON.stringify(dxrRaw).length +
    JSON.stringify(otogeIntlRaw).length +
    JSON.stringify(otogeJpRaw).length +
    JSON.stringify(arcadesRaw).length;

  const mergedSongs = buildMergedSongBundle({
    magicSongs: magicRes.data,
    magicLastModified: magicRes.lastModified,
    regionInfoIntl,
    regionInfoJp,
    dxrRaw,
    otogeIntlRaw,
    otogeJpRaw,
  });

  const dxrMeta = extractDxrMeta(dxrRaw);
  // 移除預編譯檔內會隨時間跳動嘅 fetchedAt，並移除重複嘅 aliasSearchBySong（可於前端 1ms 生成或保留極簡結構），確保 git diff 穩定
  delete dxrMeta.aliasSearchBySong;
  delete dxrMeta.fetchedAt;
  delete mergedSongs.generatedAt;

  const arcades = extractArcades(arcadesRaw);
  delete arcades.fetchedAt;

  await fs.mkdir(DATA_DIR, { recursive: true });

  const intlPayload = {
    schemaVersion: 1,
    region: 'intl',
    sourceUpdatedAt: mergedSongs.sourceUpdatedAt,
    versionNames: mergedSongs.versionNames,
    songs: mergedSongs.regions.intl,
  };
  const jpPayload = {
    schemaVersion: 1,
    region: 'jp',
    sourceUpdatedAt: mergedSongs.sourceUpdatedAt,
    versionNames: mergedSongs.versionNames,
    songs: mergedSongs.regions.jp,
  };

  const songsIntlJson = JSON.stringify(intlPayload);
  const songsJpJson = JSON.stringify(jpPayload);
  const dxrMetaJson = JSON.stringify(dxrMeta);
  const arcadesJson = JSON.stringify(arcades);

  const manifest = {
    schemaVersion: 1,
    hashes: {
      songsIntl: sha256Short(songsIntlJson),
      songsJp: sha256Short(songsJpJson),
      dxrMeta: sha256Short(dxrMetaJson),
      arcades: sha256Short(arcadesJson),
    },
    counts: {
      songsIntl: mergedSongs.regions.intl.length,
      songsJp: mergedSongs.regions.jp.length,
      sheetsWithMeta: Object.keys(dxrMeta.sheetMeta).length,
      songsWithAliases: Object.keys(dxrMeta.aliasesBySong).length,
      arcadeVenues: arcades.venues.length,
    },
    rawUpstreamBytes: rawBytesTotal,
    compiledBytes: {
      songsIntl: Buffer.byteLength(songsIntlJson),
      songsJp: Buffer.byteLength(songsJpJson),
      dxrMeta: Buffer.byteLength(dxrMetaJson),
      arcades: Buffer.byteLength(arcadesJson),
    },
  };

  await fs.rm(path.join(DATA_DIR, 'songs-merged.v1.json'), { force: true });
  await Promise.all([
    fs.writeFile(path.join(DATA_DIR, 'songs-intl.v1.json'), songsIntlJson),
    fs.writeFile(path.join(DATA_DIR, 'songs-jp.v1.json'), songsJpJson),
    fs.writeFile(path.join(DATA_DIR, 'dxr-meta.v1.json'), dxrMetaJson),
    fs.writeFile(path.join(DATA_DIR, 'arcades.v1.json'), arcadesJson),
    fs.writeFile(path.join(DATA_DIR, 'manifest.v1.json'), JSON.stringify(manifest, null, 2) + '\n'),
  ]);

  const elapsed = (performance.now() - t0).toFixed(0);
  console.log(`[build-static-data] Done in ${elapsed} ms:`, manifest);
}

main().catch((err) => {
  console.error('[build-static-data] Failed:', err);
  process.exit(1);
});
