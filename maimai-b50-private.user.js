// ==UserScript==
// @name         maimai DX B50 直觀檢視器 (Private)
// @namespace    local.maimai.b50.private
// @version      1.2.0
// @description  直接喺 maimai DX NET 一鍵睇自己/好友 B50（含歌曲封面）、頁面 LEVEL 自動轉譜面定數，支援 magic.json → DXRating v1 → otoge-db 自動備援。
// @match        https://maimaidx.jp/maimai-mobile/*
// @match        https://maimaidx-eng.com/maimai-mobile/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js
// @downloadURL  https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js
// ==/UserScript==

(() => {
  'use strict';

  // 防止喺 iframe 入面重複執行或非 maimai-NET 頁面執行
  if (window.top !== window.self) return;
  const ALLOWED_ORIGINS = ['https://maimaidx.jp', 'https://maimaidx-eng.com'];
  if (!ALLOWED_ORIGINS.includes(location.origin)) return;

  // 登入頁、錯誤頁、Aime 選擇頁唔顯示按鈕
  const path = location.pathname;
  if (
    path === '/maimai-mobile/' ||
    path.startsWith('/maimai-mobile/error') ||
    path.startsWith('/maimai-mobile/submit') ||
    path.startsWith('/maimai-mobile/aimeList')
  ) {
    return;
  }

  // 防止重複注入
  if (document.getElementById('mai-b50-private-host')) return;

  // =========================================================================
  // 常數與設定（同步自 myjian/mai-tools 架構，最高支援到 MAGiCAL v27）
  // =========================================================================

  const STORAGE_PREFIX = 'mai_b50_private_v1_';
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 小時
  const FETCH_DELAY_MS = 120; // 請求之間留少少間隔，避免短時間狂敲伺服器

  const NUM_TOP_NEW = 15;
  const NUM_TOP_OLD = 35;

  const ChartType = { STANDARD: 0, DX: 1, UTAGE: 2 };
  const Difficulty = {
    BASIC: 0,
    ADVANCED: 1,
    EXPERT: 2,
    MASTER: 3,
    ReMASTER: 4,
    UTAGE: 5,
  };
  const DIFF_TEXT = ['BASIC', 'ADVANCED', 'EXPERT', 'MASTER', 'Re:MASTER', 'UTAGE'];
  const DIFF_SHORT = ['BAS', 'ADV', 'EXP', 'MAS', 'ReM', 'UTG'];
  const DIFF_COLORS = ['#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#e879f9', '#ec4899'];

  // 擷取順序：高難度優先
  const SELF_SCORE_URLS = [
    [Difficulty.ReMASTER, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=4'],
    [Difficulty.MASTER, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=3'],
    [Difficulty.EXPERT, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=2'],
    [Difficulty.ADVANCED, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=1'],
    [Difficulty.BASIC, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=0'],
  ];

  const PLAY_HISTORY_PATH = '/maimai-mobile/record/';
  const RATING_TARGET_PATH = '/maimai-mobile/home/ratingTargetMusic/';
  const MUSIC_VERSION_PATH = '/maimai-mobile/record/musicVersion/';
  const HOME_PATH = '/maimai-mobile/home/';
  const FRIEND_LIST_PATH = '/maimai-mobile/friend/';
  const FRIEND_SCORE_URLS = [
    [Difficulty.ReMASTER, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=4&idx='],
    [Difficulty.MASTER, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=3&idx='],
    [Difficulty.EXPERT, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=2&idx='],
    [Difficulty.ADVANCED, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=1&idx='],
    [Difficulty.BASIC, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=0&idx='],
  ];
  const JACKET_PNG_BASE = 'https://otoge-db.net/maimai/jacket/';
  const JACKET_WEBP_BASE = 'https://reiwa.f5.si/jackets/maimai/';
  const DXR_COVER_BASE = 'https://shama.dxrating.net/images/cover/v2/';

  const GameVersion = {
    BUDDiES: 21,
    BUDDiES_PLUS: 22,
    PRiSM: 23,
    PRiSM_PLUS: 24,
    CiRCLE: 25,
    CiRCLE_PLUS: 26,
    MAGiCAL: 27,
  };

  const VERSION_NAMES = [
    'maimai',
    'maimai PLUS',
    'GreeN',
    'GreeN PLUS',
    'ORANGE',
    'ORANGE PLUS',
    'PiNK',
    'PiNK PLUS',
    'MURASAKi',
    'MURASAKi PLUS',
    'MiLK',
    'MiLK PLUS',
    'FiNALE',
    'でらっくす',
    'でらっくす PLUS',
    'Splash',
    'Splash PLUS',
    'UNiVERSE',
    'UNiVERSE PLUS',
    'FESTiVAL',
    'FESTiVAL PLUS',
    'BUDDiES',
    'BUDDiES PLUS',
    'PRiSM',
    'PRiSM PLUS',
    'CiRCLE',
    'CiRCLE PLUS',
    'MAGiCAL',
  ];

  // 原版 mai-tools 將呢啲 URL 用 Base64 編碼，呢度直接明文列出方便你核對來源（均為公開唯讀 JSON）
  const MAGIC_URLS = {
    18: 'https://gist.githubusercontent.com/myjian/ee569d74f422d4e255065d8b02ea294a/raw/maidx_lv_universeplus.json',
    19: 'https://gist.githubusercontent.com/myjian/0855c8947b547d7b9b888158512dde69/raw/maidx_lv_festival.json',
    20: 'https://gist.githubusercontent.com/myjian/ad2685872fd7f5cd7a47ecb340514e6b/raw/maidx_lv_festivalplus.json',
    21: 'https://gist.githubusercontent.com/myjian/e8d8bb272f32c2c8a6854143de1caad1/raw/',
    22: 'https://gist.githubusercontent.com/myjian/f059331eb9daefeb0dc57ce15e6f73e9/raw/',
    23: 'https://myjian.github.io/Taiwan-independence/external/magic-prism.json',
    24: 'https://myjian.github.io/Taiwan-independence/external/magic-prism-plus.json',
    25: 'https://myjian.github.io/Taiwan-independence/external/magic-circle.json',
    26: 'https://myjian.github.io/Taiwan-independence/external/magic-circle-plus.json',
    27: 'https://myjian.github.io/Taiwan-independence/external/magic.json',
  };
  const SUPPORTED_VERSIONS = Object.keys(MAGIC_URLS).map(Number).sort((a, b) => a - b);
  const LATEST_DB_VERSION = SUPPORTED_VERSIONS[SUPPORTED_VERSIONS.length - 1];
  const MAI_TOOLS_BASE_URL = 'https://myjian.github.io/mai-tools';
  const DXRATING_API_URL = 'https://miruku.dxrating.net/api/v1/dxdata';
  const DXRATING_GITHUB_URL =
    'https://raw.githubusercontent.com/gekichumai/dxrating/main/packages/dxdata/dxdata.json';
  const OTOGE_DB_URLS = {
    jp: 'https://raw.githubusercontent.com/zvuc/otoge-db/main/maimai/data/music-ex.json',
    intl: 'https://raw.githubusercontent.com/zvuc/otoge-db/main/maimai/data/music-ex-intl.json',
  };
  const SOURCE_LABELS = {
    magic: 'myjian (magic.json)',
    dxrating: 'DXRating v1 API',
    otoge: 'otoge-db',
  };
  let dynamicVersionNames = [];

  // 與 myjian/mai-tools src/common/rank-functions.ts 完全一致嘅換算係數表
  const RANK_DEFS = [
    { minAchv: 100.5, factor: 0.224, title: 'SSS+' },
    { minAchv: 100.0, factor: 0.216, title: 'SSS', maxAchv: 100.4999, maxFactor: 0.222 },
    { minAchv: 99.5, factor: 0.211, title: 'SS+', maxAchv: 99.9999, maxFactor: 0.214 },
    { minAchv: 99.0, factor: 0.208, title: 'SS' },
    { minAchv: 98.0, factor: 0.203, title: 'S+', maxAchv: 98.9999, maxFactor: 0.206 },
    { minAchv: 97.0, factor: 0.2, title: 'S' },
    { minAchv: 94.0, factor: 0.168, title: 'AAA', maxAchv: 96.9999, maxFactor: 0.176 },
    { minAchv: 90.0, factor: 0.152, title: 'AA' },
    { minAchv: 80.0, factor: 0.136, title: 'A' },
    { minAchv: 75.0, factor: 0.12, title: 'BBB', maxAchv: 79.9999, maxFactor: 0.128 },
    { minAchv: 70.0, factor: 0.112, title: 'BB' },
    { minAchv: 60.0, factor: 0.096, title: 'B' },
    { minAchv: 50.0, factor: 0.08, title: 'C' },
    { minAchv: 0.0, factor: 0.016, title: 'D' },
  ];
  const RANK_SSS_PLUS = RANK_DEFS[0];

  // 與 myjian/mai-tools src/common/removed-songs.ts 同步
  function getRemovedSongs(region, gameVer) {
    if (region === 'jp') {
      if (gameVer > GameVersion.BUDDiES) {
        return [
          '全世界共通リズム感テスト',
          '君の知らない物語',
          'Our Fighting',
          'おじゃま虫',
          'はじめまして地球人さん',
          'ヒビカセ',
          'アンチクロックワイズ',
        ];
      }
      return ['全世界共通リズム感テスト'];
    }
    if (region === 'intl') {
      const list = [
        'コネクト',
        'シュガーソングとビターステップ',
        'Mr. Wonderland',
        'ワンダーラスト',
        'LOSER',
        'U.S.A.',
        '新宝島',
        'アウトサイダー',
        'ジャガーノート',
      ];
      if (gameVer > GameVersion.BUDDiES) {
        list.push(
          '泥の分際で私だけの大切を奪おうだなんて',
          'テリトリーバトル',
          'くらべられっ子',
          'あの世行きのバスに乗ってさらば。',
          'アンダーキッズ'
        );
      }
      return list;
    }
    return [];
  }

  // =========================================================================
  // 基礎工具函式
  // =========================================================================

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getText(el) {
    return el ? (el.textContent || '').trim() : '';
  }

  function getRegionFromOrigin(origin = location.origin) {
    return origin === 'https://maimaidx-eng.com' ? 'intl' : 'jp';
  }

  function getVersionName(ver) {
    return VERSION_NAMES[ver] || dynamicVersionNames[ver] || `v${ver}`;
  }

  function getChartTypeName(ct) {
    if (ct === ChartType.DX) return 'DX';
    if (ct === ChartType.STANDARD) return 'STD';
    return 'UTG';
  }

  function normalizeSongName(name) {
    if (name === 'D✪N’T  ST✪P  R✪CKIN’') return 'D✪N’T ST✪P R✪CKIN’';
    return String(name || '')
      .replace(/" \+ '/g, '')
      .replace(/' \+ "/g, '');
  }

  function getSongNickname(name, genre) {
    if (name === 'Link') {
      return String(genre || '').includes('niconico') ? 'Link (nico)' : 'Link (org)';
    }
    return name;
  }

  function getGenreFromNickname(nickname) {
    if (nickname === 'Link (nico)') return 'niconico';
    if (nickname === 'Link (org)') return 'maimai';
    return '';
  }

  function getSongKey(name, genre, chartType, difficulty) {
    return `${getSongNickname(name, genre)} [${getChartTypeName(chartType)}] ${difficulty}`;
  }

  function getSheetIdForDxRatingNet(name, genre, chartType, difficulty) {
    const songName =
      name !== 'Link' ? name : String(genre || '').includes('niconico') ? 'Link (2)' : 'Link';
    const ct = chartType === ChartType.DX ? 'dx' : chartType === ChartType.STANDARD ? 'std' : 'utage';
    const diffNames = ['basic', 'advanced', 'expert', 'master', 'remaster', 'utage'];
    return `${songName}__dxrt__${ct}__dxrt__${diffNames[difficulty] || 'unknown'}`;
  }

  function getArcadeSongLink(title, chartType, difficulty) {
    const q = new URLSearchParams({
      title,
      types: chartType === ChartType.DX ? 'dx' : 'std',
      difficulties: (DIFF_TEXT[difficulty] || '').replace(':', '').toLowerCase(),
    });
    return `https://arcade-songs.zetaraku.dev/maimai/?${q.toString()}`;
  }

  function getMinConstant(gameVer, officialLv) {
    if (!officialLv) return 1;
    const clean = String(officialLv).trim().replace(/\?+$/, '');
    const base = parseInt(clean, 10);
    if (Number.isNaN(base)) return 1;
    const minPlus = gameVer > GameVersion.BUDDiES ? 0.6 : 0.7;
    return clean.endsWith('+') ? base + minPlus : base;
  }

  function getRankIndex(achv) {
    return RANK_DEFS.findIndex((r) => achv >= r.minAchv);
  }

  function getRankByAchv(achv) {
    const idx = getRankIndex(achv);
    return idx >= 0 ? RANK_DEFS[idx] : RANK_DEFS[RANK_DEFS.length - 1];
  }

  function getRating(level, achv) {
    const capped = Math.min(achv, RANK_SSS_PLUS.minAchv);
    const rank = getRankByAchv(capped);
    const posLv = Math.abs(level);
    if (rank.maxAchv && rank.maxFactor && rank.maxAchv === achv) {
      return posLv * rank.maxAchv * rank.maxFactor;
    }
    return posLv * capped * rank.factor;
  }

  function formatTime(ts) {
    if (!ts) return '未有紀錄';
    try {
      return new Date(ts).toLocaleString('zh-HK', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return new Date(ts).toLocaleString();
    }
  }

  // =========================================================================
  // localStorage 快取讀寫
  // =========================================================================

  function lsGet(key, fallback = null) {
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function lsSet(key, val) {
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(val));
    } catch (e) {
      console.warn('[B50 Private] localStorage write failed:', e);
    }
  }

  function lsRemoveByPrefix() {
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  }

  function loadCachedWithTTL(key) {
    const entry = lsGet(key);
    if (!entry || typeof entry !== 'object') return null;
    if (entry.expireAt && entry.expireAt > Date.now() && entry.data) {
      return { data: entry.data, fresh: true };
    }
    if (entry.data) {
      return { data: entry.data, fresh: false };
    }
    return null;
  }

  function saveCachedWithTTL(key, data, ttlMs = CACHE_TTL_MS) {
    lsSet(key, { data, expireAt: Date.now() + ttlMs });
  }

  // =========================================================================
  // 定數資料庫（SongDatabase）與手動覆蓋解析
  // =========================================================================

  class SongDatabase {
    constructor(gameVer, region) {
      this.gameVer = gameVer;
      this.region = region;
      this.dxMap = new Map();
      this.standardMap = new Map();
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
          return typeof nv === 'number' && !Number.isNaN(nv) && nv !== 0 ? nv : existing.lv[i];
        });
      }
      map.set(key, {
        ...existing,
        ...update,
        lv: levels,
      });
      return true;
    }

    deleteSong(name) {
      this.dxMap.delete(name);
      this.standardMap.delete(name);
    }

    getSongProperties(songName, genre, chartType) {
      if (!songName) return null;
      const map = chartType === ChartType.DX ? this.dxMap : this.standardMap;
      return map.get(songName) || map.get(getSongNickname(songName, genre)) || null;
    }
  }

  function parseManualOverrides(input) {
    if (!input) return [];
    const results = [];
    for (const rawLine of input.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      // 支援 mai-tools 格式：TITLE##dx/std##bas/adv/exp/mas/rem##14.2
      const parts = line.split('##');
      if (parts.length !== 4) continue;
      const name = parts[0].trim();
      const ctStr = parts[1].trim().toLowerCase();
      const diffStr = parts[2].trim().toLowerCase();
      const level = parseFloat(parts[3].trim());
      const diff = DIFF_SHORT.findIndex((d) => d.toLowerCase() === diffStr);
      if (!name || diff < 0 || diff > Difficulty.ReMASTER || !(level > 0)) continue;
      results.push({
        name,
        genre: getGenreFromNickname(name),
        dx: ctStr === 'dx' ? ChartType.DX : ChartType.STANDARD,
        diff,
        level,
      });
    }
    return results;
  }

  async function fetchJsonSafe(url, returnMeta = false) {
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

  function mapOtogeVersion(verStr) {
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

  function normalizeFromDxRating(raw, region) {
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
        // DXRating docs: 空 serverIds 代表已從所有伺服器移除
        if (!(Array.isArray(sh.serverIds) && sh.serverIds.length === 0)) {
          entry._allRemoved = false;
        }
      }
    }

    const songs = [];
    for (const entry of grouped.values()) {
      const debut = entry._baseDebut >= 0 ? entry._baseDebut : entry.debut;
      if (debut < 0 || entry._allRemoved) continue;
      // 若冇 Re:MASTER 就裁到 4 格，減少 localStorage 空間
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

  function normalizeFromOtogeDb(raw, gameVer) {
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

  async function fetchMagicSource(gameVer, region, forceRefresh, onStatus) {
    const dbVer = MAGIC_URLS[gameVer] ? gameVer : LATEST_DB_VERSION;
    const magicKey = `src_magic_${dbVer}`;
    const regionKey = `songinfo_${region}`;

    let cached = loadCachedWithTTL(magicKey);
    if (!forceRefresh && cached && cached.fresh) {
      return { ...cached.data, fromCache: true };
    }

    onStatus?.(`正在下載 myjian 定數表 (${getVersionName(dbVer)})...`);
    const { data: songs, lastModified } = await fetchJsonSafe(MAGIC_URLS[dbVer], true);
    if (!Array.isArray(songs) || !songs.length) {
      throw new Error('magic.json 格式無效或為空');
    }
    // 清理 genre 缺失但有 nickname 嘅舊條目
    for (const s of songs) {
      if (!s.genre) s.genre = getGenreFromNickname(s.nickname || s.name);
    }

    let regionInfo = null;
    const cachedRegion = loadCachedWithTTL(regionKey);
    if (!forceRefresh && cachedRegion && cachedRegion.fresh) {
      regionInfo = cachedRegion.data;
    } else {
      try {
        regionInfo = await fetchJsonSafe(`${MAI_TOOLS_BASE_URL}/data/song-info/${region}.json`);
        saveCachedWithTTL(regionKey, regionInfo);
      } catch {
        regionInfo = cachedRegion ? cachedRegion.data : null;
      }
    }

    const payload = {
      source: 'magic',
      songs,
      regionInfo,
      versionNames: [],
      sourceUpdatedAt: lastModified,
      fetchedAt: Date.now(),
    };
    saveCachedWithTTL(magicKey, payload);
    return { ...payload, fromCache: false };
  }

  async function fetchDxRatingSource(region, forceRefresh, onStatus) {
    const key = `src_dxrating_${region}`;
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
    const normalized = normalizeFromDxRating(raw, region);
    if (!normalized.songs.length) {
      throw new Error('DXRating 曲庫解析失敗或為空');
    }
    const payload = {
      source: 'dxrating',
      songs: normalized.songs,
      regionInfo: null,
      versionNames: normalized.versionNames,
      sourceUpdatedAt: normalized.sourceUpdatedAt,
      fetchedAt: Date.now(),
      hasCovers: true,
    };
    saveCachedWithTTL(key, payload);
    return { ...payload, fromCache: false };
  }

  async function fetchOtogeSource(gameVer, region, forceRefresh, onStatus) {
    const key = `src_otoge_${region}`;
    const cached = loadCachedWithTTL(key);
    if (!forceRefresh && cached && cached.fresh && cached.data?.hasCovers) {
      return { ...cached.data, fromCache: true };
    }

    onStatus?.(`正在下載 otoge-db (${region.toUpperCase()}) 曲庫...`);
    const url = OTOGE_DB_URLS[region] || OTOGE_DB_URLS.jp;
    const raw = await fetchJsonSafe(url);
    const normalized = normalizeFromOtogeDb(raw, gameVer);
    if (!normalized.songs.length) {
      throw new Error('otoge-db 曲庫解析失敗或為空');
    }
    const payload = {
      source: 'otoge',
      songs: normalized.songs,
      regionInfo: null,
      versionNames: [],
      sourceUpdatedAt: null,
      fetchedAt: Date.now(),
      hasCovers: true,
    };
    saveCachedWithTTL(key, payload);
    return { ...payload, fromCache: false };
  }

  function getSourceOrder(preferred) {
    if (preferred === 'dxrating') return ['dxrating', 'magic', 'otoge'];
    if (preferred === 'otoge') return ['otoge', 'dxrating', 'magic'];
    return ['magic', 'dxrating', 'otoge'];
  }

  async function loadSongDatabase(gameVer, region, onStatus, options = {}) {
    const preferred = options.preferredSource || 'auto';
    const forceRefresh = Boolean(options.forceRefresh);
    const order = getSourceOrder(preferred);
    const errors = [];
    let payload = null;
    let usedFallbackSource = false;

    for (let i = 0; i < order.length; i++) {
      const src = order[i];
      try {
        if (src === 'magic') {
          payload = await fetchMagicSource(gameVer, region, forceRefresh, onStatus);
        } else if (src === 'dxrating') {
          payload = await fetchDxRatingSource(region, forceRefresh, onStatus);
        } else if (src === 'otoge') {
          payload = await fetchOtogeSource(gameVer, region, forceRefresh, onStatus);
        }
        usedFallbackSource = i > 0;
        break;
      } catch (e) {
        console.warn(`[B50 Private] source "${src}" failed:`, e);
        errors.push(`${SOURCE_LABELS[src]}: ${e.message}`);
      }
    }

    // 所有網絡來源都失敗時，嘗試退回任何過期本地快取
    if (!payload) {
      for (const src of order) {
        const key =
          src === 'magic'
            ? `src_magic_${MAGIC_URLS[gameVer] ? gameVer : LATEST_DB_VERSION}`
            : `src_${src}_${region}`;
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

    if (Array.isArray(payload.versionNames) && payload.versionNames.length) {
      dynamicVersionNames = payload.versionNames;
    }

    const db = new SongDatabase(gameVer, region);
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

    for (const removed of getRemovedSongs(region, gameVer)) {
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

  // =========================================================================
  // maimai DX NET 頁面擷取邏輯
  // =========================================================================

  const domParser = new DOMParser();

  async function fetchPage(url) {
    const res = await fetch(url, { credentials: 'same-origin', redirect: 'error' }).catch((err) => {
      throw new Error(`無法載入 ${url}（可能登入已過期或網絡異常）：${err.message}`);
    });
    if (!res.ok) {
      throw new Error(`載入 ${url} 失敗 (HTTP ${res.status})`);
    }
    const html = await res.text();
    const doc = domParser.parseFromString(html, 'text/html');
    // 若果被導向到錯誤頁或登入表單
    if (doc.querySelector('form[action*="submit"] input[name="segaId"]') || doc.querySelector('.p_10.f_14.t_c a[href*="login"]')) {
      throw new Error('登入狀態已失效，請重新登入 maimai DX NET 後再試。');
    }
    return doc;
  }

  function extractChartType(row) {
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

  function extractDifficultyByName(name) {
    const idx = DIFF_TEXT.indexOf(String(name || '').toUpperCase());
    return idx < 0 ? Difficulty.ReMASTER : idx;
  }

  function extractChartDifficulty(row) {
    const target = row.classList.contains('pointer') ? row : row.querySelector('.pointer') || row;
    const m = (target.className || '').match(/music_([a-z]+)_score_back/);
    return m ? extractDifficultyByName(m[1]) : Difficulty.MASTER;
  }

  function extractSongNameFromListRow(row) {
    const playElem = row.querySelector('.basic_block.break');
    if (playElem && playElem.childNodes.length) {
      return normalizeSongName(playElem.childNodes[playElem.childNodes.length - 1].nodeValue || '').trim();
    }
    const nameElem = row.querySelector('.music_name_block');
    return normalizeSongName(getText(nameElem));
  }

  function extractListApFc(row) {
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

  function extractListSync(row) {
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

  function extractDxScore(row) {
    const blocks = row.querySelectorAll('.music_score_block');
    if (blocks.length !== 2) return null;
    const nodes = blocks[1].childNodes;
    const textNode = nodes[nodes.length - 1];
    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return null;
    const segs = textNode.nodeValue.split('/').map((s) => s.replace(/,/g, '').trim());
    if (segs.length !== 2) return null;
    const player = parseInt(segs[0], 10);
    const max = parseInt(segs[1], 10);
    if (Number.isNaN(player) || Number.isNaN(max) || max <= 0) return null;
    return { player, max, ratio: player / max };
  }

  function extractProfileFromDoc(doc) {
    const nameEl = doc.querySelector('.name_block');
    const ratingEl = doc.querySelector('.rating_block');
    const playerName = getText(nameEl) || null;
    const ratingTxt = getText(ratingEl);
    const officialRating = ratingTxt ? parseInt(ratingTxt.replace(/[^\d]/g, ''), 10) : null;
    return {
      playerName,
      officialRating: Number.isNaN(officialRating) ? null : officialRating,
    };
  }

  async function detectGameVersion() {
    const cached = loadCachedWithTTL('game_ver');
    if (cached && cached.fresh && Number.isInteger(cached.data)) {
      return cached.data;
    }
    const readFromDoc = (doc) => {
      const opt = doc.querySelector('select[name=version] option:last-of-type');
      if (opt) {
        const v = parseInt(opt.value, 10);
        if (!Number.isNaN(v)) return v;
      }
      return null;
    };
    let ver = readFromDoc(document);
    if (ver === null) {
      const doc = await fetchPage(MUSIC_VERSION_PATH);
      ver = readFromDoc(doc);
    }
    if (ver !== null) {
      saveCachedWithTTL('game_ver', ver);
      return ver;
    }
    return cached ? cached.data : LATEST_DB_VERSION;
  }

  const AP_FC_MAP = { fc: 'FC', fcplus: 'FC+', ap: 'AP', applus: 'AP+' };
  const genreByIdxCache = new Map();

  async function fetchSongGenreByIdx(idx) {
    if (genreByIdxCache.has(idx)) return genreByIdxCache.get(idx);
    await sleep(FETCH_DELAY_MS);
    const doc = await fetchPage(`/maimai-mobile/record/musicDetail/?idx=${encodeURIComponent(idx)}`);
    const genre = getText(doc.querySelector('.t_r.blue'));
    genreByIdxCache.set(idx, genre);
    return genre;
  }

  async function fetchRecentPlays(gameVer, visitedKeys) {
    const doc = await fetchPage(PLAY_HISTORY_PATH);
    const rows = Array.from(doc.querySelectorAll('.main_wrapper .p_10.t_l.f_0.v_b')).filter(
      (row) => !!row.querySelector('.playlog_achievement_label_block + img.playlog_achievement_newrecord')
    );
    const records = [];
    for (const row of rows) {
      const titleEl = row.querySelector('.m_5.p_5.f_13');
      if (!titleEl) continue;
      const textNode = Array.from(titleEl.childNodes)
        .reverse()
        .find((n) => n.nodeType === Node.TEXT_NODE);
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

      const stampImgs = row.querySelectorAll('.playlog_result_innerblock > img');
      let fcap = null;
      if (stampImgs[0]) {
        const s = (stampImgs[0].getAttribute('src') || '').replace(/\?ver=.*$/, '');
        const keyName = s.substring(s.lastIndexOf('/') + 1, s.lastIndexOf('.'));
        fcap = AP_FC_MAP[keyName] || null;
      }

      const key = getSongKey(songName, genre, chartType, difficulty);
      if (visitedKeys.has(key)) continue;
      visitedKeys.add(key);

      records.push({
        songName,
        genre,
        difficulty,
        chartType,
        achievement,
        fcap,
        sync: null,
        dxscore: null,
        fallbackLevel: getMinConstant(gameVer, ''),
        source: 'recent',
        fcapUnknown: false,
        imgUrl: imgSrc && (imgSrc.startsWith('https://') || imgSrc.startsWith('/maimai-mobile/')) ? imgSrc : null,
      });
    }
    return records;
  }

  async function fetchDifficultyScores(difficulty, url, gameVer, visitedKeys) {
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
      const key = getSongKey(songName, currentGenre, chartType, difficulty);
      if (visitedKeys.has(key)) continue;
      visitedKeys.add(key);

      records.push({
        songName,
        genre: currentGenre,
        difficulty,
        chartType,
        achievement,
        fcap: extractListApFc(row),
        sync: extractListSync(row),
        dxscore: extractDxScore(row),
        fallbackLevel: getMinConstant(gameVer, lvText),
        officialLvText: lvText,
        source: 'scoreList',
        fcapUnknown: false,
      });
    }
    return records;
  }

  async function fetchRatingTargetFallback(gameVer, visitedKeys) {
    const doc = path === RATING_TARGET_PATH ? document : await fetchPage(RATING_TARGET_PATH);
    const rows = Array.from(doc.querySelectorAll('.main_wrapper.t_c .m_15'));
    const records = [];
    for (const row of rows) {
      const form = row.getElementsByTagName('form')[0];
      const idx = form && form.elements.namedItem('idx') ? form.elements.namedItem('idx').value : null;
      if (!idx) continue;

      const songName = extractSongNameFromListRow(row);
      const genre = songName === 'Link' ? await fetchSongGenreByIdx(idx) : '';
      const difficulty = extractChartDifficulty(row);
      const chartType = extractChartType(row);
      const key = getSongKey(songName, genre, chartType, difficulty);
      if (visitedKeys.has(key)) continue;
      visitedKeys.add(key);

      const scoreBlocks = row.querySelectorAll('.music_score_block');
      const achievement = scoreBlocks[0] ? parseFloat(getText(scoreBlocks[0])) : 0;
      if (!achievement) continue;
      const lvText = getText(row.querySelector('.music_lv_block'));

      records.push({
        songName,
        genre,
        difficulty,
        chartType,
        achievement,
        fcap: null,
        sync: null,
        dxscore: null,
        fallbackLevel: getMinConstant(gameVer, lvText),
        officialLvText: lvText,
        source: 'ratingTarget',
        fcapUnknown: true, // ratingTargetMusic 頁面本身唔顯示 AP/FC 圖示
      });
    }
    return records;
  }

  // =========================================================================
  // 好友 B50 擷取（只支援已加入「最愛」嘅好友）
  // =========================================================================

  function extractFriendApFc(row) {
    const img = row.querySelector('tr:last-child td:last-child img:nth-child(2)');
    if (!img) return null;
    const src = (img.getAttribute('src') || '').replace(/\?ver=.*$/, '');
    const status = src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.'));
    if (!status || status === 'back') return null;
    return status.replace('ap', 'AP').replace('p', '+').toUpperCase();
  }

  function extractFriendSync(row) {
    const img = row.querySelector('tr:last-child td:last-child img:first-child');
    if (!img) return null;
    const src = (img.getAttribute('src') || '').replace(/\?ver=.*$/, '');
    const status = src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.'));
    if (!status || status === 'back') return null;
    return status.toUpperCase().replace('P', '+').replace('FDX', 'FSD');
  }

  function parseFavoriteFriendsFromDoc(doc) {
    const friends = [];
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

  async function fetchFavoriteFriends() {
    if (path === FRIEND_LIST_PATH) {
      return parseFavoriteFriendsFromDoc(document);
    }
    const doc = await fetchPage(FRIEND_LIST_PATH);
    return parseFavoriteFriendsFromDoc(doc);
  }

  async function fetchFriendDifficultyScores(friendIdx, difficulty, baseUrl, gameVer, visitedKeys) {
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
  // 歌曲封面 URL 組合（支援 otoge-db PNG → reiwa WebP → DXRating JPG）
  // =========================================================================

  function getCoverUrls(rec, props) {
    const candidates = [];
    if (rec?.imgUrl && /^https:\/\/|^\/maimai-mobile\//.test(rec.imgUrl)) {
      candidates.push(rec.imgUrl);
    }
    if (props?.ico) {
      const ico = String(props.ico).replace(/\.[a-z0-9]+$/i, '');
      candidates.push(`${JACKET_PNG_BASE}${encodeURIComponent(ico)}.png`);
      candidates.push(`${JACKET_WEBP_BASE}${encodeURIComponent(ico)}.webp`);
    }
    if (props?.dxrImg) {
      candidates.push(`${DXR_COVER_BASE}${encodeURIComponent(props.dxrImg)}.jpg`);
    }
    return {
      primary: candidates[0] || '',
      fallback: candidates[1] || '',
      fallback2: candidates[2] || '',
    };
  }

  // =========================================================================
  // 頁面 LEVEL 方塊自動改顯示譜面定數（例如 14 → 14.1 / 13+ → 13.8）
  // =========================================================================

  function formatConstantLabel(rawLv, gameVer, officialText) {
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
    // 1. 先試常見 class
    const direct = row.querySelector(
      '.music_lv_block, .playlog_lv_block, .playlog_level_block, .music_lv_back, [class*="level_txt"], [class*="lv_txt"]'
    );
    if (direct) return direct;

    // 2. 匹配「LEVEL」標籤隔離/下方嘅數值方塊（如 iPad/手機最新 playlog 排版）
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

    // 3. 後備掃描（避開達成率、分數、排名與標題）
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

  function restorePageLevels() {
    document.querySelectorAll('[data-mai-orig-lv]').forEach((el) => {
      el.textContent = el.dataset.maiOrigLv;
      const origStyle = el.dataset.maiOrigStyle || '';
      if (origStyle) el.setAttribute('style', origStyle);
      else el.removeAttribute('style');
      delete el.dataset.maiOrigLv;
      delete el.dataset.maiOrigStyle;
    });
    document.querySelectorAll('.mai-b50-injected-lv').forEach((el) => el.remove());
  }

  function replacePageLevelsWithConstants(db, gameVer) {
    if (!db) return;

    // A) 最近遊玩紀錄 /maimai-mobile/record/
    if (path === PLAY_HISTORY_PATH) {
      const rows = Array.from(document.querySelectorAll('.main_wrapper .p_10.t_l.f_0.v_b'));
      for (const row of rows) {
        const titleEl = row.querySelector('.m_5.p_5.f_13');
        if (!titleEl) continue;
        const textNode = Array.from(titleEl.childNodes)
          .reverse()
          .find((n) => n.nodeType === Node.TEXT_NODE);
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
          const badge = document.createElement('span');
          badge.className = 'mai-b50-injected-lv f_r';
          badge.style.cssText = `color:${DIFF_COLORS[diff]};font-weight:800;margin-left:6px;`;
          badge.textContent = formatConstantLabel(rawLv, gameVer, '').text;
          titleEl.appendChild(badge);
        }
      }
      return;
    }

    // B) 單筆遊玩紀錄詳情 /maimai-mobile/record/playlogDetail/
    if (path.startsWith('/maimai-mobile/record/playlogDetail/')) {
      const diffImg = document.querySelector('.playlog_top_container img.playlog_diff');
      if (!diffImg) return;
      const src = diffImg.getAttribute('src') || '';
      const diff = extractDifficultyByName(src.substring(src.lastIndexOf('_') + 1, src.lastIndexOf('.')));
      if (diff === Difficulty.UTAGE) return;
      const chartType = extractChartType(document.body);
      if (chartType === ChartType.UTAGE) return;
      const songName = extractSongNameFromListRow(document.body);
      const songImg = document.querySelector('img.music_img');
      const imgSrc = songImg ? songImg.getAttribute('src') || '' : '';
      const genre =
        songName === 'Link' ? (imgSrc.includes('e90f79d9dcff84df') ? 'niconico' : 'maimai') : '';
      const props = db.getSongProperties(songName, genre, chartType);
      const rawLv = props && typeof props.lv[diff] === 'number' ? props.lv[diff] : 0;
      const lvEl = findPlaylogLevelEl(document.body);
      if (lvEl) {
        const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
        const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
        applyLevelReplacement(lvEl, text, estimated);
      } else if (rawLv !== 0) {
        const titleEl = document.querySelector('.basic_block.break');
        if (titleEl && !titleEl.querySelector('.mai-b50-injected-lv')) {
          const badge = document.createElement('div');
          badge.className = 'mai-b50-injected-lv f_r';
          badge.style.cssText = `color:${DIFF_COLORS[diff]};font-weight:800;`;
          badge.textContent = formatConstantLabel(rawLv, gameVer, '').text;
          titleEl.appendChild(badge);
        }
      }
      return;
    }

    // C) 歌曲詳情頁 /maimai-mobile/record/musicDetail/
    if (path.startsWith('/maimai-mobile/record/musicDetail/')) {
      if (document.querySelectorAll('.music_utage_btn').length > 0) return;
      const songName = normalizeSongName(getText(document.querySelector('.m_5.f_15.break')));
      const genre = getText(document.querySelector('.t_r.blue'));
      const chartType = extractChartType(document.body);
      const props = db.getSongProperties(songName, genre, chartType);

      Array.from(document.querySelectorAll('.music_detail_table tr')).forEach((row, idx) => {
        const lvEl = row.querySelector('.music_lv_back');
        if (!lvEl) return;
        const rawLv = props && typeof props.lv[idx] === 'number' ? props.lv[idx] : 0;
        const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
        const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
        applyLevelReplacement(lvEl, text, estimated);
      });
      ['basic', 'advanced', 'expert', 'master', 'remaster'].forEach((id, idx) => {
        const lvEl = document.querySelector(`#${id} .music_lv_back`);
        if (!lvEl) return;
        const rawLv = props && typeof props.lv[idx] === 'number' ? props.lv[idx] : 0;
        const origLv = lvEl.dataset.maiOrigLv || getText(lvEl);
        const { text, estimated } = formatConstantLabel(rawLv, gameVer, origLv);
        applyLevelReplacement(lvEl, text, estimated);
      });
      return;
    }

    // D) 歌曲清單、Rating 對象曲、好友對戰列表
    if (
      path.startsWith('/maimai-mobile/record/music') ||
      path === RATING_TARGET_PATH ||
      path.startsWith('/maimai-mobile/friend/friendGenreVs/battleStart/') ||
      path.startsWith('/maimai-mobile/friend/friendLevelVs/battleStart/')
    ) {
      const urlDiffParam = parseInt(new URLSearchParams(location.search).get('diff') || '', 10);
      const rows = Array.from(document.querySelectorAll('.main_wrapper.t_c .m_15'));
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

  // =========================================================================
  // B50 計算與推分建議
  // =========================================================================

  function compareByRating(a, b) {
    return b.rating - a.rating || b.level - a.level || b.achievement - a.achievement;
  }

  function applyManualOverridesToDb(baseDb, overridesText) {
    const overrides = parseManualOverrides(overridesText);
    if (!overrides.length) return new Set();
    const overrideKeys = new Set();
    for (const ov of overrides) {
      const lvArr = [NaN, NaN, NaN, NaN, NaN];
      lvArr[ov.diff] = ov.level;
      const updated = baseDb.updateSong({
        name: ov.name,
        genre: ov.genre,
        dx: ov.dx,
        lv: lvArr,
      });
      if (!updated) {
        // 如果曲庫完全未有呢首歌（超新曲），直接插入臨時條目
        baseDb.insertOrUpdateSong({
          name: ov.name,
          genre: ov.genre,
          dx: ov.dx,
          debut: baseDb.gameVer,
          lv: lvArr.map((v) => (Number.isNaN(v) ? 0 : v)),
        });
      }
      overrideKeys.add(getSongKey(ov.name, ov.genre, ov.dx, ov.diff));
    }
    return overrideKeys;
  }

  function getNextRatingTarget(record, floorBaseline, includeAp) {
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

  function computeCandidates(records, topCount, includeAp) {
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

  function analyzeRating(baseDb, rawRecords, region, gameVer, overridesText) {
    // 複製一份 SongDatabase，避免手動覆蓋污染原始快取
    const db = new SongDatabase(gameVer, region);
    baseDb.dxMap.forEach((v, k) => db.dxMap.set(k, { ...v, lv: v.lv.slice() }));
    baseDb.standardMap.forEach((v, k) => db.standardMap.set(k, { ...v, lv: v.lv.slice() }));
    const overrideKeys = applyManualOverridesToDb(db, overridesText);

    const removed = new Set(getRemovedSongs(region, gameVer));
    const includePrevVer = gameVer >= GameVersion.CiRCLE;
    const newRecords = [];
    const oldRecords = [];
    let estimatedCount = 0;
    let unknownFcapTargetCount = 0;

    for (const rec of rawRecords) {
      if (removed.has(rec.songName)) continue;
      const props = db.getSongProperties(rec.songName, rec.genre, rec.chartType);
      const rawLv = props && typeof props.lv[rec.difficulty] === 'number' ? props.lv[rec.difficulty] : 0;

      let level;
      let isEstimated;
      const isOverride = overrideKeys.has(
        getSongKey(rec.songName, rec.genre, rec.chartType, rec.difficulty)
      );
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

    return {
      newRecords,
      oldRecords,
      newTopCount,
      oldTopCount,
      newSum,
      oldSum,
      total: newSum + oldSum,
      estimatedCount,
      unknownFcapTargetCount,
      includePrevVer,
      newCandidates: computeCandidates(newRecords, newTopCount, includePrevVer),
      oldCandidates: computeCandidates(oldRecords, oldTopCount, includePrevVer),
    };
  }

  // =========================================================================
  // 匯出與複製工具
  // =========================================================================

  function downloadFile(content, filename, mime = 'application/json') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function formatB50PlainText(data, region, gameVer, profile) {
    const lines = [];
    const name = profile?.playerName ? `${profile.playerName} ` : '';
    lines.push(`maimai DX B50 — ${name}[${region.toUpperCase()} / ${getVersionName(gameVer)}]`);
    lines.push(
      `總 Rating: ${data.total}${profile?.officialRating ? ` (公式: ${profile.officialRating})` : ''} | B35: ${data.oldSum} | B15: ${data.newSum}`
    );
    lines.push('');
    const fmt = (r, i) => {
      const tag = r.fcap ? ` ${r.fcap}` : '';
      const est = r.isEstimated ? '~' : '';
      return `${String(i + 1).padStart(2, ' ')}. [${getChartTypeName(r.chartType)} ${DIFF_SHORT[r.difficulty]} ${r.level.toFixed(1)}${est}] ${r.songName} — ${r.achievement.toFixed(4)}% (${r.rankTitle}${tag}) → ${r.intRating}${r.apBonus ? ' (+1AP)' : ''}`;
    };
    lines.push(`=== 新曲 B15 (${data.newSum}) ===`);
    data.newRecords.slice(0, data.newTopCount).forEach((r, i) => lines.push(fmt(r, i)));
    lines.push('');
    lines.push(`=== 舊曲 B35 (${data.oldSum}) ===`);
    data.oldRecords.slice(0, data.oldTopCount).forEach((r, i) => lines.push(fmt(r, i)));
    return lines.join('\n');
  }

  // =========================================================================
  // 介面樣式（Shadow DOM 隔離，完全唔會受 maimai-NET CSS 影響）
  // =========================================================================

  const STYLES = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang HK", "Noto Sans TC", "Microsoft JhengHei", sans-serif;
      color: #f1f5f9;
      font-size: 14px;
      line-height: 1.45;
    }
    * { box-sizing: border-box; }
    .fab {
      position: fixed;
      left: 16px;
      bottom: calc(18px + env(safe-area-inset-bottom, 0px));
      z-index: 2147483000;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 10px 16px;
      border-radius: 999px;
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%);
      color: #f8fafc;
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.02em;
      cursor: pointer;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(56, 189, 248, 0.25);
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .fab:hover {
      transform: translateY(-2px);
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55), 0 0 0 2px rgba(56, 189, 248, 0.5);
    }
    .fab-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: linear-gradient(135deg, #38bdf8, #a855f7);
      box-shadow: 0 0 8px #38bdf8;
    }
    .fab-rt {
      font-variant-numeric: tabular-nums;
      color: #7dd3fc;
      font-weight: 800;
    }
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483100;
      background: rgba(2, 6, 23, 0.72);
      backdrop-filter: blur(6px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 12px;
    }
    .backdrop.open { display: flex; }
    .modal {
      width: min(1160px, 100%);
      max-height: min(92vh, 960px);
      display: flex;
      flex-direction: column;
      background: #0f172a;
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 16px;
      overflow: hidden;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 18px;
      background: linear-gradient(90deg, rgba(30, 41, 59, 0.96), rgba(15, 23, 42, 0.96));
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      flex-wrap: wrap;
    }
    .title-wrap { display: flex; align-items: center; gap: 10px; }
    .title {
      font-size: 17px;
      font-weight: 800;
      background: linear-gradient(90deg, #38bdf8, #c084fc);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .meta { font-size: 12px; color: #94a3b8; }
    .header-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .db-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 18px;
      background: rgba(15, 23, 42, 0.92);
      border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      font-size: 12px;
      color: #94a3b8;
    }
    .db-bar-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .db-bar-right { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .db-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      background: rgba(56, 189, 248, 0.14);
      color: #7dd3fc;
      border: 1px solid rgba(56, 189, 248, 0.3);
    }
    .db-pill.fallback {
      background: rgba(245, 158, 11, 0.16);
      color: #fde68a;
      border-color: rgba(245, 158, 11, 0.4);
    }
    select, input[type="text"], textarea {
      background: #1e293b;
      color: #f1f5f9;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 12px;
      outline: none;
    }
    select:focus, input[type="text"]:focus, textarea:focus { border-color: #38bdf8; }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 7px 12px;
      border-radius: 8px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.12s, border-color 0.12s, opacity 0.12s;
      white-space: nowrap;
    }
    .btn:hover:not(:disabled) { background: #334155; border-color: #475569; }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-primary {
      background: linear-gradient(135deg, #0284c7, #7c3aed);
      border-color: rgba(125, 211, 252, 0.35);
      color: #fff;
      font-weight: 700;
    }
    .btn-primary:hover:not(:disabled) {
      filter: brightness(1.1);
      background: linear-gradient(135deg, #0284c7, #7c3aed);
    }
    .btn-close {
      width: 32px;
      height: 32px;
      padding: 0;
      border-radius: 8px;
      font-size: 18px;
      line-height: 1;
    }
    .body {
      flex: 1;
      overflow-y: auto;
      padding: 16px 18px 22px;
    }
    .progress-box {
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 12px;
      padding: 12px 14px;
      margin-bottom: 14px;
    }
    .progress-top { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 8px; }
    .progress-track {
      height: 8px;
      border-radius: 999px;
      background: #0f172a;
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #38bdf8, #a855f7);
      transition: width 0.2s ease;
    }
    .alert {
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 12px;
      margin-bottom: 12px;
      border: 1px solid transparent;
    }
    .alert-warn { background: rgba(245, 158, 11, 0.12); border-color: rgba(245, 158, 11, 0.35); color: #fde68a; }
    .alert-err { background: rgba(239, 68, 68, 0.14); border-color: rgba(239, 68, 68, 0.4); color: #fecaca; }
    .alert-ok { background: rgba(34, 197, 94, 0.12); border-color: rgba(34, 197, 94, 0.35); color: #bbf7d0; }
    .empty {
      text-align: center;
      padding: 46px 16px;
      color: #cbd5e1;
    }
    .empty h3 { margin: 0 0 8px; font-size: 19px; color: #f8fafc; }
    .empty p { margin: 0 0 18px; color: #94a3b8; font-size: 13px; max-width: 520px; margin-inline: auto; }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .stat-card {
      background: #1e293b;
      border: 1px solid rgba(148, 163, 184, 0.16);
      border-radius: 12px;
      padding: 12px 14px;
    }
    .stat-card.highlight {
      background: linear-gradient(135deg, rgba(14, 165, 233, 0.16), rgba(168, 85, 247, 0.16));
      border-color: rgba(56, 189, 248, 0.38);
    }
    .stat-label { font-size: 11px; color: #94a3b8; font-weight: 600; margin-bottom: 4px; }
    .stat-val { font-size: 24px; font-weight: 800; font-variant-numeric: tabular-nums; color: #f8fafc; }
    .stat-sub { font-size: 11px; color: #94a3b8; margin-top: 2px; }
    .diff-pos { color: #4ade80; font-weight: 700; }
    .diff-neg { color: #f87171; font-weight: 700; }
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 12px;
    }
    .tabs { display: flex; gap: 6px; flex-wrap: wrap; }
    .tab {
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 700;
      border: 1px solid transparent;
      background: #1e293b;
      color: #94a3b8;
      cursor: pointer;
    }
    .tab.active {
      background: #334155;
      color: #f8fafc;
      border-color: #38bdf8;
    }
    .filters { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .section-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      margin: 14px 0 8px;
      padding-bottom: 4px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    }
    .section-title { font-size: 14px; font-weight: 800; color: #f8fafc; }
    .section-sub { font-size: 12px; color: #94a3b8; font-variant-numeric: tabular-nums; }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 9px;
    }
    .song-card {
      position: relative;
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 10px;
      background: #1e293b;
      border: 1px solid rgba(148, 163, 184, 0.14);
      border-left: 4px solid var(--diff-color, #a855f7);
      border-radius: 10px;
      padding: 8px 10px;
      transition: transform 0.12s, border-color 0.12s;
      text-decoration: none;
      color: inherit;
      min-width: 0;
    }
    .song-card:hover { transform: translateY(-1px); border-color: rgba(148, 163, 184, 0.4); }
    .song-card.out { opacity: 0.72; }
    .cover-wrap {
      position: relative;
      flex: 0 0 58px;
      width: 58px;
      height: 58px;
      border-radius: 8px;
      overflow: hidden;
      background: linear-gradient(135deg, rgba(15, 23, 42, 0.9), rgba(51, 65, 85, 0.8));
      border: 1px solid rgba(148, 163, 184, 0.22);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .cover-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .cover-ph {
      font-size: 20px;
      color: var(--diff-color, #94a3b8);
      opacity: 0.8;
      user-select: none;
    }
    .card-main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .card-top { display: flex; justify-content: space-between; align-items: center; gap: 4px; }
    .card-rank { font-size: 11px; font-weight: 800; color: #94a3b8; font-variant-numeric: tabular-nums; flex-shrink: 0; }
    .badges { display: flex; align-items: center; gap: 3px; flex-wrap: wrap; justify-content: flex-end; }
    .badge {
      display: inline-block;
      padding: 1px 4px;
      border-radius: 4px;
      font-size: 9.5px;
      font-weight: 800;
      line-height: 1.35;
      letter-spacing: 0.02em;
    }
    .badge-dx { background: rgba(249, 115, 22, 0.2); color: #fdba74; border: 1px solid rgba(249, 115, 22, 0.35); }
    .badge-std { background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); }
    .badge-diff { color: #0f172a; background: var(--diff-color, #a855f7); }
    .badge-ap { background: rgba(250, 204, 21, 0.22); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.45); }
    .badge-fc { background: rgba(52, 211, 153, 0.18); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.35); }
    .badge-est { background: rgba(245, 158, 11, 0.2); color: #fcd34d; }
    .badge-ov { background: rgba(56, 189, 248, 0.2); color: #bae6fd; }
    .card-name {
      font-size: 12.5px;
      font-weight: 700;
      color: #f8fafc;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .card-bottom {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 4px;
    }
    .card-achv { font-size: 11.5px; font-weight: 700; font-variant-numeric: tabular-nums; color: #e2e8f0; }
    .card-rank-title { font-size: 10px; color: #cbd5e1; margin-left: 3px; font-weight: 800; }
    .card-rt-wrap { text-align: right; flex-shrink: 0; }
    .card-rt { font-size: 17px; font-weight: 900; line-height: 1; color: #7dd3fc; font-variant-numeric: tabular-nums; }
    .card-lv { font-size: 10px; color: #94a3b8; font-variant-numeric: tabular-nums; margin-top: 2px; }
    .tbl-song-cell { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .tbl-cover-wrap {
      flex: 0 0 28px;
      width: 28px;
      height: 28px;
      border-radius: 5px;
      overflow: hidden;
      background: #0f172a;
      border: 1px solid rgba(148, 163, 184, 0.22);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .tbl-cover-wrap .cover-ph { font-size: 12px; }
    .tbl-song-link { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #f1f5f9; text-decoration: none; }
    .tbl-song-link:hover { color: #7dd3fc; text-decoration: underline; }
    .friend-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      padding: 8px 12px;
      margin-bottom: 12px;
      background: rgba(168, 85, 247, 0.14);
      border: 1px solid rgba(168, 85, 247, 0.38);
      border-radius: 10px;
      font-size: 12px;
      color: #e9d5ff;
    }
    .friends-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 9px;
      margin-top: 10px;
    }
    .friend-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      background: #1e293b;
      border: 1px solid rgba(148, 163, 184, 0.2);
      border-radius: 10px;
    }
    .friend-card-name { font-size: 13px; font-weight: 800; color: #f8fafc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .friend-card-sub { font-size: 11px; color: #94a3b8; font-variant-numeric: tabular-nums; margin-top: 2px; }
    .toggle-label {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      color: #cbd5e1;
      cursor: pointer;
      user-select: none;
    }
    .toggle-label input { accent-color: #38bdf8; cursor: pointer; }
    .table-wrap { overflow-x: auto; border: 1px solid rgba(148, 163, 184, 0.16); border-radius: 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid rgba(148, 163, 184, 0.1); white-space: nowrap; }
    th { background: #1e293b; color: #94a3b8; font-weight: 700; position: sticky; top: 0; }
    tr:hover td { background: rgba(51, 65, 85, 0.35); }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    td.name-col { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .drawer {
      margin-top: 16px;
      background: #1e293b;
      border: 1px solid rgba(148, 163, 184, 0.18);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .drawer summary { cursor: pointer; font-weight: 700; font-size: 12px; color: #cbd5e1; }
    .drawer textarea { width: 100%; min-height: 82px; margin-top: 8px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .export-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
    .toast {
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 2147483200;
      background: #0ea5e9;
      color: #0f172a;
      font-weight: 800;
      font-size: 13px;
      padding: 8px 16px;
      border-radius: 999px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      display: none;
    }
    .toast.show { display: block; }
    @media (max-width: 640px) {
      .backdrop { padding: 0; align-items: flex-end; }
      .modal { border-radius: 16px 16px 0 0; max-height: 94vh; width: 100%; }
      .cards-grid { grid-template-columns: 1fr; }
      .stat-val { font-size: 20px; }
    }
  `;

  // =========================================================================
  // 狀態管理與 UI 渲染
  // =========================================================================

  const savedPrefs = lsGet('prefs', {}) || {};
  function savePrefs(patch) {
    Object.assign(savedPrefs, patch);
    lsSet('prefs', savedPrefs);
  }

  const state = {
    open: false,
    loading: false,
    dbRefreshing: false,
    progressText: '',
    progressPct: 0,
    error: '',
    notice: '',
    tab: 'b50', // b50 | new | old | all | suggest
    viewMode: savedPrefs.viewMode || 'cards',
    showPageConstants: savedPrefs.showPageConstants !== false,
    dbSource: savedPrefs.dbSource || 'auto', // auto | magic | dxrating | otoge
    activeSource: null,
    sourceUpdatedAt: null,
    dbFetchedAt: null,
    dbSongCount: 0,
    usedFallbackSource: false,
    fallbackErrors: [],
    isExpiredCache: false,
    diffFilter: 'all',
    search: '',
    sortBy: 'rating', // rating | level | achv
    region: getRegionFromOrigin(),
    gameVer: LATEST_DB_VERSION,
    isFallbackVer: false,
    dbVer: LATEST_DB_VERSION,
    rawRecords: [],
    profile: { playerName: null, officialRating: null },
    timestamp: null,
    overridesText: lsGet('overrides', '') || '',
    baseDb: null,
    ratingData: null,
    mode: 'self', // self | friend
    friendsList: null,
    friendsLoading: false,
    friendsError: '',
    selectedFriend: null,
    friendRecords: [],
    friendRatingData: null,
    friendTimestamp: null,
    friendCache: {},
  };

  // 啟動時先讀本地快取（唔會自動敲 maimai-NET 伺服器）
  const cachedScores = lsGet('scores');
  if (cachedScores && Array.isArray(cachedScores.records) && cachedScores.records.length) {
    state.rawRecords = cachedScores.records;
    state.profile = cachedScores.profile || state.profile;
    state.timestamp = cachedScores.timestamp || null;
    state.region = cachedScores.region || state.region;
    state.gameVer = cachedScores.gameVer || state.gameVer;
    state.ratingData = cachedScores.summary || null;
  }

  // 建立 Shadow DOM Host
  const host = document.createElement('div');
  host.id = 'mai-b50-private-host';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${STYLES}</style>
    <button type="button" class="fab" id="fab" title="開啟 B50 檢視器 (Alt+B)">
      <span class="fab-dot"></span>
      <span>B50</span>
      <span class="fab-rt" id="fab-rt"></span>
    </button>
    <div class="backdrop" id="backdrop">
      <div class="modal" role="dialog" aria-modal="true" aria-label="maimai DX B50">
        <div class="header" id="header"></div>
        <div class="db-bar" id="db-bar"></div>
        <div class="body" id="body"></div>
      </div>
    </div>
    <div class="toast" id="toast"></div>`;
  document.body.appendChild(host);

  const $fab = shadow.getElementById('fab');
  const $fabRt = shadow.getElementById('fab-rt');
  const $backdrop = shadow.getElementById('backdrop');
  const $header = shadow.getElementById('header');
  const $dbBar = shadow.getElementById('db-bar');
  const $body = shadow.getElementById('body');
  const $toast = shadow.getElementById('toast');

  // 安全嘅圖片錯誤後備（唔用 inline onerror，避免 CSP/XSS 問題）
  $body.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG' || !img.classList.contains('cover-img')) return;
      if (img.dataset.fb1) {
        img.src = img.dataset.fb1;
        delete img.dataset.fb1;
      } else if (img.dataset.fb2) {
        img.src = img.dataset.fb2;
        delete img.dataset.fb2;
      } else {
        img.style.display = 'none';
        const ph = img.nextElementSibling;
        if (ph && ph.classList.contains('cover-ph')) {
          ph.style.display = 'block';
        }
      }
    },
    true
  );

  let toastTimer = null;
  function showToast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2400);
  }

  function updateFab() {
    $fabRt.textContent = state.ratingData ? `· ${state.ratingData.total}` : '';
  }

  function applyDbMeta(dbInfo) {
    state.baseDb = dbInfo.db;
    state.dbVer = dbInfo.dbVer;
    state.isFallbackVer = dbInfo.isFallbackVer;
    state.activeSource = dbInfo.source;
    state.sourceUpdatedAt = dbInfo.sourceUpdatedAt;
    state.dbFetchedAt = dbInfo.fetchedAt;
    state.dbSongCount = dbInfo.songCount;
    state.usedFallbackSource = dbInfo.usedFallbackSource;
    state.fallbackErrors = dbInfo.fallbackErrors || [];
    state.isExpiredCache = dbInfo.isExpiredCache;
  }

  async function ensureDbAndRecalc(silent = false, forceRefresh = false) {
    try {
      const dbInfo = await loadSongDatabase(
        state.gameVer,
        state.region,
        silent ? null : (msg) => setProgress(msg, state.progressPct),
        { preferredSource: state.dbSource, forceRefresh }
      );
      applyDbMeta(dbInfo);
      if (state.showPageConstants) {
        replacePageLevelsWithConstants(dbInfo.db, state.gameVer);
      }
      if (state.rawRecords.length) {
        state.ratingData = analyzeRating(
          dbInfo.db,
          state.rawRecords,
          state.region,
          state.gameVer,
          state.overridesText
        );
        lsSet('scores', {
          records: state.rawRecords,
          profile: state.profile,
          timestamp: state.timestamp,
          region: state.region,
          gameVer: state.gameVer,
          summary: {
            total: state.ratingData.total,
            newSum: state.ratingData.newSum,
            oldSum: state.ratingData.oldSum,
          },
        });
        updateFab();
      }
      if (state.friendRecords.length) {
        state.friendRatingData = analyzeRating(
          dbInfo.db,
          state.friendRecords,
          state.region,
          state.gameVer,
          state.overridesText
        );
      }
    } catch (e) {
      state.error = e.message || String(e);
    }
    render();
  }

  async function refreshSongDbOnly() {
    if (state.dbRefreshing || state.loading) return;
    state.dbRefreshing = true;
    state.error = '';
    renderDbBar();
    try {
      await ensureDbAndRecalc(true, true);
      if (!state.error) {
        const label = SOURCE_LABELS[state.activeSource] || state.activeSource;
        showToast(
          state.isExpiredCache
            ? `無法連線，暫用過期快取 (${label})`
            : `定數已更新：${label} (${state.dbSongCount} 組)`
        );
      }
    } finally {
      state.dbRefreshing = false;
      renderDbBar();
    }
  }

  async function loadFavoriteFriendsList(force = false) {
    if (state.friendsLoading) return;
    if (!force && Array.isArray(state.friendsList)) return;
    state.friendsLoading = true;
    state.friendsError = '';
    renderResults();
    try {
      state.friendsList = await fetchFavoriteFriends();
    } catch (e) {
      state.friendsError = e.message || String(e);
    } finally {
      state.friendsLoading = false;
      renderResults();
    }
  }

  async function runFriendFetch(friend, force = false) {
    if (!friend || !friend.idx || state.loading) return;
    state.open = true;
    $backdrop.classList.add('open');
    state.mode = 'friend';
    state.selectedFriend = friend;
    state.tab = 'b50';
    state.error = '';
    state.notice = '';

    // 同一 session 內切換已抓過嘅好友直接用快取
    const mem = state.friendCache[friend.idx];
    if (!force && mem && state.baseDb) {
      state.friendRecords = mem.records;
      state.friendTimestamp = mem.timestamp;
      state.friendRatingData = analyzeRating(
        state.baseDb,
        mem.records,
        state.region,
        state.gameVer,
        state.overridesText
      );
      render();
      return;
    }

    state.loading = true;
    state.friendRatingData = null;
    render();
    try {
      setProgress(`偵測版本與定數表（好友：${friend.name}）...`, 10);
      const region = getRegionFromOrigin();
      const detectedVer = await detectGameVersion();
      state.region = region;
      state.gameVer = detectedVer;

      const dbInfo = await loadSongDatabase(
        detectedVer,
        region,
        (msg) => setProgress(msg, 18),
        { preferredSource: state.dbSource, forceRefresh: false }
      );
      applyDbMeta(dbInfo);

      const visited = new Set();
      let all = [];
      for (let i = 0; i < FRIEND_SCORE_URLS.length; i++) {
        const [diff, url] = FRIEND_SCORE_URLS[i];
        setProgress(`擷取好友 ${friend.name} · ${DIFF_TEXT[diff]} (${i + 1}/5)...`, 25 + i * 14);
        await sleep(FETCH_DELAY_MS + 60);
        all = all.concat(
          await fetchFriendDifficultyScores(friend.idx, diff, url, detectedVer, visited)
        );
      }
      if (!all.length) {
        throw new Error(`讀唔到好友「${friend.name}」嘅分數，請確認對方已加入「最愛好友（★）」且有遊玩紀錄。`);
      }
      setProgress('計算好友 B50...', 96);
      const now = Date.now();
      state.friendRecords = all;
      state.friendTimestamp = now;
      state.friendCache[friend.idx] = { records: all, timestamp: now };
      state.friendRatingData = analyzeRating(
        dbInfo.db,
        all,
        region,
        detectedVer,
        state.overridesText
      );
      state.notice = `已擷取好友「${friend.name}」共 ${all.length} 張譜面成績。`;
    } catch (e) {
      state.error = e.message || String(e);
    } finally {
      state.loading = false;
      state.progressPct = 0;
      render();
    }
  }

  function setProgress(text, pct) {
    state.progressText = text;
    state.progressPct = pct;
    const fill = shadow.getElementById('prog-fill');
    const label = shadow.getElementById('prog-label');
    const pctEl = shadow.getElementById('prog-pct');
    if (fill && label && pctEl) {
      fill.style.width = `${pct}%`;
      label.textContent = text;
      pctEl.textContent = `${Math.round(pct)}%`;
    } else {
      render();
    }
  }

  async function runFullFetch() {
    if (state.loading) return;
    state.loading = true;
    state.error = '';
    state.notice = '';
    render();

    try {
      setProgress('偵測遊戲版本與區服...', 8);
      const region = getRegionFromOrigin();
      const detectedVer = await detectGameVersion();
      state.region = region;
      state.gameVer = detectedVer;

      // 嘗試取得玩家名同公式 Rating
      let profile = extractProfileFromDoc(document);
      if (!profile.playerName || profile.officialRating === null) {
        try {
          const homeDoc = await fetchPage(HOME_PATH);
          const hp = extractProfileFromDoc(homeDoc);
          profile = {
            playerName: profile.playerName || hp.playerName,
            officialRating: profile.officialRating ?? hp.officialRating,
          };
        } catch {
          // 忽略非致命錯誤
        }
      }
      state.profile = profile;

      setProgress('下載譜面定數表...', 18);
      const dbInfo = await loadSongDatabase(
        detectedVer,
        region,
        (msg) => setProgress(msg, 20),
        { preferredSource: state.dbSource, forceRefresh: false }
      );
      applyDbMeta(dbInfo);
      const db = dbInfo.db;

      const visited = new Set();
      let all = [];

      setProgress('擷取最近遊玩紀錄（New Record）...', 28);
      try {
        all = all.concat(await fetchRecentPlays(detectedVer, visited));
      } catch (e) {
        console.warn('[B50 Private] recent plays failed:', e);
      }

      for (let i = 0; i < SELF_SCORE_URLS.length; i++) {
        const [diff, url] = SELF_SCORE_URLS[i];
        setProgress(`擷取 ${DIFF_TEXT[diff]} 成績 (${i + 1}/5)...`, 35 + i * 11);
        await sleep(FETCH_DELAY_MS);
        try {
          all = all.concat(await fetchDifficultyScores(diff, url, detectedVer, visited));
        } catch (e) {
          console.warn(`[B50 Private] diff ${diff} failed:`, e);
          throw e;
        }
      }

      setProgress('補漏擷取 Rating 對象曲清單...', 92);
      await sleep(FETCH_DELAY_MS);
      try {
        all = all.concat(await fetchRatingTargetFallback(detectedVer, visited));
      } catch (e) {
        console.warn('[B50 Private] ratingTargetMusic failed:', e);
      }

      if (!all.length) {
        throw new Error('擷取唔到任何成績，請確認你已經登入 maimai DX NET 並且帳號有遊玩紀錄。');
      }

      setProgress('計算 B50...', 98);
      state.mode = 'self';
      state.rawRecords = all;
      state.timestamp = Date.now();
      state.ratingData = analyzeRating(db, all, region, detectedVer, state.overridesText);
      if (state.showPageConstants) {
        replacePageLevelsWithConstants(db, detectedVer);
      }

      lsSet('scores', {
        records: all,
        profile: state.profile,
        timestamp: state.timestamp,
        region: state.region,
        gameVer: state.gameVer,
        summary: {
          total: state.ratingData.total,
          newSum: state.ratingData.newSum,
          oldSum: state.ratingData.oldSum,
        },
      });
      state.notice = `已成功擷取 ${all.length} 張譜面成績，全部數據只存喺本地瀏覽器。`;
      updateFab();
    } catch (e) {
      state.error = e.message || String(e);
    } finally {
      state.loading = false;
      state.progressPct = 0;
      render();
    }
  }

  function filterAndSort(list, forceRatingSort = false) {
    const q = state.search.trim().toLowerCase();
    const df = state.diffFilter;
    const out = list.filter((r) => {
      if (df !== 'all' && String(r.difficulty) !== df) return false;
      if (q && !r.songName.toLowerCase().includes(q)) return false;
      return true;
    });
    if (forceRatingSort || state.sortBy === 'rating') {
      out.sort(compareByRating);
    } else if (state.sortBy === 'level') {
      out.sort((a, b) => b.level - a.level || b.rating - a.rating);
    } else if (state.sortBy === 'achv') {
      out.sort((a, b) => b.achievement - a.achievement || b.rating - a.rating);
    }
    return out;
  }

  function renderCoverHtml(r, isSmall = false) {
    const cu = r.coverUrls || {};
    const wrapClass = isSmall ? 'tbl-cover-wrap' : 'cover-wrap';
    if (!cu.primary) {
      return `<div class="${wrapClass}"><span class="cover-ph">♪</span></div>`;
    }
    const fb1 = cu.fallback ? ` data-fb1="${esc(cu.fallback)}"` : '';
    const fb2 = cu.fallback2 ? ` data-fb2="${esc(cu.fallback2)}"` : '';
    return `<div class="${wrapClass}"><img class="cover-img" src="${esc(cu.primary)}"${fb1}${fb2} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" /><span class="cover-ph" style="display:none">♪</span></div>`;
  }

  function renderCard(r, displayIdx, showOutDim = false) {
    const color = DIFF_COLORS[r.difficulty] || '#a855f7';
    const ctBadge =
      r.chartType === ChartType.DX
        ? '<span class="badge badge-dx">DX</span>'
        : '<span class="badge badge-std">STD</span>';
    const fcapBadge = r.fcap
      ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}">${esc(r.fcap)}</span>`
      : '';
    const estBadge = r.isEstimated
      ? '<span class="badge badge-est" title="暫無精確官方定數，以等級下限估算">估算~</span>'
      : r.isOverride
        ? '<span class="badge badge-ov" title="已套用手動定數覆蓋">覆蓋</span>'
        : '';
    const unknownApTip = r.fcapUnknown
      ? ' title="此曲僅從對象曲清單補漏擷取，未能讀取 AP/FC 狀態"'
      : '';
    const href = getArcadeSongLink(r.songName, r.chartType, r.difficulty);
    return `<a class="song-card ${showOutDim && !r.isTarget ? 'out' : ''}" style="--diff-color:${color}" href="${esc(href)}" target="_blank" rel="noopener noreferrer"${unknownApTip}>
      ${renderCoverHtml(r, false)}
      <div class="card-main">
        <div class="card-top">
          <span class="card-rank">#${displayIdx}${r.fcapUnknown ? ' ?' : ''}</span>
          <div class="badges">
            ${ctBadge}
            <span class="badge badge-diff">${esc(DIFF_SHORT[r.difficulty])}</span>
            ${fcapBadge}${estBadge}
          </div>
        </div>
        <div class="card-name" title="${esc(r.songName)}">${esc(r.songName)}</div>
        <div class="card-bottom">
          <div>
            <span class="card-achv">${r.achievement.toFixed(4)}%</span>
            <span class="card-rank-title">${esc(r.rankTitle)}</span>
          </div>
          <div class="card-rt-wrap">
            <div class="card-rt">${r.intRating}${r.apBonus ? '<span style="font-size:10px;color:#fde047;margin-left:2px">+1</span>' : ''}</div>
            <div class="card-lv">定數 ${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</div>
          </div>
        </div>
      </div>
    </a>`;
  }

  function renderTable(list, isSuggest = false) {
    if (!list.length) {
      return '<div style="padding:18px;text-align:center;color:#94a3b8;font-size:12px;">沒有符合條件的歌曲。</div>';
    }
    const rows = list
      .map((r, i) => {
        const href = getArcadeSongLink(r.songName, r.chartType, r.difficulty);
        const color = DIFF_COLORS[r.difficulty] || '#a855f7';
        const fcapBadge = r.fcap
          ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}">${esc(r.fcap)}</span>`
          : r.fcapUnknown
            ? '<span style="color:#fcd34d" title="對象曲清單無 AP/FC 資料">?</span>'
            : '-';
        const extra = isSuggest
          ? `<td class="num" style="color:#7dd3fc;font-weight:700">${esc(r.target.name)}</td>
             <td class="num" style="color:#4ade80;font-weight:800">+${r.target.delta}</td>
             <td class="num">+${r.target.cost.toFixed(r.target.name === 'AP' ? 2 : 4)}%</td>`
          : `<td class="num">${r.version >= 0 ? esc(getVersionName(r.version)) : '?'}</td>`;
        return `<tr>
          <td class="num">${r.rankNo || i + 1}</td>
          <td class="name-col" title="${esc(r.songName)}"><div class="tbl-song-cell">${renderCoverHtml(r, true)}<a class="tbl-song-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(r.songName)}</a></div></td>
          <td><span class="badge ${r.chartType === ChartType.DX ? 'badge-dx' : 'badge-std'}">${esc(getChartTypeName(r.chartType))}</span></td>
          <td style="color:${color};font-weight:800">${esc(DIFF_SHORT[r.difficulty])}</td>
          <td class="num">${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</td>
          <td class="num">${r.achievement.toFixed(4)}%</td>
          <td>${esc(r.rankTitle)}</td>
          <td>${fcapBadge}</td>
          <td class="num" style="color:#7dd3fc;font-weight:800">${r.intRating}${r.apBonus ? ' (+1)' : ''}</td>
          ${extra}
        </tr>`;
      })
      .join('');

    return `<div class="table-wrap"><table>
      <thead><tr>
        <th class="num">#</th>
        <th>歌曲</th>
        <th>類型</th>
        <th>難度</th>
        <th class="num">定數</th>
        <th class="num">達成率</th>
        <th>評價</th>
        <th>FC/AP</th>
        <th class="num">R 值</th>
        ${isSuggest ? '<th class="num">目標</th><th class="num">升分</th><th class="num">距離</th>' : '<th class="num">版本</th>'}
      </tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  function renderHeader() {
    const versionOptions = SUPPORTED_VERSIONS.slice()
      .reverse()
      .map(
        (v) =>
          `<option value="${v}" ${v === state.gameVer ? 'selected' : ''}>${esc(getVersionName(v))}${v >= GameVersion.CiRCLE ? ' (AP+1)' : ''}</option>`
      )
      .join('');
    // 若 maimai-NET 偵測到未來版本（高於資料庫），保留該選項
    const extraVerOpt = !MAGIC_URLS[state.gameVer]
      ? `<option value="${state.gameVer}" selected>v${state.gameVer} (新版本)</option>`
      : '';
    const isFriendMode = state.mode === 'friend' && state.selectedFriend;
    const activeTime = isFriendMode ? state.friendTimestamp : state.timestamp;

    $header.innerHTML = `
      <div class="title-wrap">
        <span class="title">maimai DX B50 檢視器</span>
        <span class="meta">${activeTime ? `更新：${esc(formatTime(activeTime))}` : '尚未擷取'}</span>
      </div>
      <div class="header-actions">
        <select id="sel-region" title="區服">
          <option value="intl" ${state.region === 'intl' ? 'selected' : ''}>國際版 (INTL)</option>
          <option value="jp" ${state.region === 'jp' ? 'selected' : ''}>日本版 (JP)</option>
        </select>
        <select id="sel-ver" title="計分版本">${extraVerOpt}${versionOptions}</select>
        <button type="button" class="btn btn-primary" id="btn-fetch" ${state.loading ? 'disabled' : ''}>
          ${state.loading ? '擷取中...' : state.rawRecords.length ? (isFriendMode ? '↻ 擷取自己' : '↻ 重新擷取') : '🚀 立即擷取'}
        </button>
        <button type="button" class="btn btn-close" id="btn-close" title="關閉 (Esc)">×</button>
      </div>
    `;

    shadow.getElementById('btn-fetch').onclick = () => runFullFetch();
    shadow.getElementById('btn-close').onclick = () => toggleModal(false);
    shadow.getElementById('sel-region').onchange = (e) => {
      state.region = e.target.value;
      ensureDbAndRecalc(true);
    };
    shadow.getElementById('sel-ver').onchange = (e) => {
      state.gameVer = parseInt(e.target.value, 10);
      ensureDbAndRecalc(true);
    };
  }

  function renderDbBar() {
    const activeLabel = state.activeSource
      ? SOURCE_LABELS[state.activeSource] || state.activeSource
      : '尚未載入';
    const timeInfo = state.sourceUpdatedAt
      ? `來源更新：${formatTime(state.sourceUpdatedAt)}`
      : state.dbFetchedAt
        ? `快取時間：${formatTime(state.dbFetchedAt)}`
        : '自動備援：magic.json → DXRating v1 → otoge-db';
    const pillClass = state.usedFallbackSource || state.isExpiredCache ? 'db-pill fallback' : 'db-pill';
    const pillText = state.isExpiredCache
      ? `過期快取：${activeLabel}`
      : state.usedFallbackSource
        ? `備援中：${activeLabel}`
        : state.activeSource
          ? `定數來源：${activeLabel}`
          : '定數來源：待機';

    $dbBar.innerHTML = `
      <div class="db-bar-left">
        <span class="${pillClass}">${esc(pillText)}</span>
        <span>${esc(timeInfo)}${state.dbSongCount ? ` · ${state.dbSongCount} 組譜面` : ''}</span>
      </div>
      <div class="db-bar-right">
        <label class="toggle-label" title="自動將 maimai-NET 頁面上的 14 / 14+ 改顯示為精確定數（例如 14.1 / 14.2）">
          <input type="checkbox" id="chk-page-lv" ${state.showPageConstants ? 'checked' : ''} />
          <span>頁面定數</span>
        </label>
        <select id="sel-db-src" title="選擇歌曲定數來源" ${state.loading || state.dbRefreshing ? 'disabled' : ''}>
          <option value="auto" ${state.dbSource === 'auto' ? 'selected' : ''}>自動切換 (推薦)</option>
          <option value="magic" ${state.dbSource === 'magic' ? 'selected' : ''}>myjian (magic.json)</option>
          <option value="dxrating" ${state.dbSource === 'dxrating' ? 'selected' : ''}>DXRating v1 API</option>
          <option value="otoge" ${state.dbSource === 'otoge' ? 'selected' : ''}>otoge-db</option>
        </select>
        <button type="button" class="btn" id="btn-refresh-db" ${state.loading || state.dbRefreshing ? 'disabled' : ''} title="強制重新下載最新歌曲定數（唔會清走手動覆蓋）">
          ${state.dbRefreshing ? '更新中...' : '↻ 更新定數'}
        </button>
      </div>
    `;

    shadow.getElementById('chk-page-lv').onchange = async (e) => {
      state.showPageConstants = e.target.checked;
      savePrefs({ showPageConstants: state.showPageConstants });
      if (state.showPageConstants) {
        if (!state.baseDb) await ensureDbAndRecalc(true, false);
        else replacePageLevelsWithConstants(state.baseDb, state.gameVer);
        showToast('已開啟頁面顯示定數');
      } else {
        restorePageLevels();
        showToast('已還原頁面原本等級顯示');
      }
    };
    shadow.getElementById('sel-db-src').onchange = (e) => {
      state.dbSource = e.target.value;
      savePrefs({ dbSource: state.dbSource });
      state.error = '';
      ensureDbAndRecalc(true, false).then(() => {
        if (!state.error && state.activeSource) {
          showToast(`已切換定數來源：${SOURCE_LABELS[state.activeSource] || state.activeSource}`);
        }
      });
    };
    shadow.getElementById('btn-refresh-db').onclick = () => refreshSongDbOnly();
  }

  function renderBody() {
    const parts = [];
    const isFriendMode = state.mode === 'friend' && Boolean(state.selectedFriend);
    const d = isFriendMode ? state.friendRatingData : state.ratingData;
    const activeProfile = isFriendMode
      ? {
          playerName: state.selectedFriend.name,
          officialRating: state.selectedFriend.officialRating,
        }
      : state.profile;
    const activeRawCount = isFriendMode ? state.friendRecords.length : state.rawRecords.length;

    if (state.loading) {
      parts.push(`<div class="progress-box">
        <div class="progress-top">
          <span id="prog-label">${esc(state.progressText || '準備中...')}</span>
          <span id="prog-pct">${Math.round(state.progressPct)}%</span>
        </div>
        <div class="progress-track"><div class="progress-fill" id="prog-fill" style="width:${state.progressPct}%"></div></div>
      </div>`);
    }

    if (state.error) {
      parts.push(`<div class="alert alert-err">⚠️ ${esc(state.error)}</div>`);
    }
    if (state.notice && !state.loading) {
      parts.push(`<div class="alert alert-ok">✅ ${esc(state.notice)}</div>`);
    }
    if (state.usedFallbackSource && state.activeSource && !state.loading) {
      const reason = state.fallbackErrors.length ? `（原因：${state.fallbackErrors.join('；')}）` : '';
      parts.push(`<div class="alert alert-warn">⚠️ 主來源暫時無法連線，已自動切換至 <b>${esc(SOURCE_LABELS[state.activeSource] || state.activeSource)}</b>${state.isExpiredCache ? ' 的過期本地快取' : ''}${esc(reason)}</div>`);
    }

    if (isFriendMode) {
      parts.push(`<div class="friend-banner">
        <span>👥 正在檢視好友：<b>${esc(state.selectedFriend.name)}</b></span>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn" id="btn-refetch-friend" ${state.loading ? 'disabled' : ''}>↻ 重抓此好友</button>
          <button type="button" class="btn" id="btn-back-self">← 返回自己 B50</button>
        </div>
      </div>`);
    }

    const hasValidData = Boolean(d && d.newRecords);
    if (!hasValidData && state.tab !== 'friends') {
      if (isFriendMode && state.loading) {
        $body.innerHTML = parts.join('');
        bindFriendBanner();
        return;
      }
      if (!isFriendMode && state.rawRecords.length > 0 && !state.error) {
        parts.push(`<div class="empty">
          <h3>正在讀取本地快取並計算 B50...</h3>
          <p>已搵到本地儲存嘅 ${state.rawRecords.length} 張譜面成績，正套用定數表重算。</p>
        </div>`);
      } else {
        parts.push(`<div class="empty">
          <h3>一鍵喺本頁睇齊你同好友嘅 B50</h3>
          <p>唔再需要開新分頁、唔再依賴 <code>window.opener</code>。按下「立即擷取」後會即時喺本地計出 B15 / B35（連歌曲封面），亦可以直接睇「最愛好友」嘅 B50。</p>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            <button type="button" class="btn btn-primary" id="btn-fetch-hero" ${state.loading ? 'disabled' : ''}>
              ${state.loading ? '擷取中...' : '🚀 開始擷取自己 B50'}
            </button>
            <button type="button" class="btn" id="btn-go-friends" ${state.loading ? 'disabled' : ''}>
              👥 睇好友 B50
            </button>
          </div>
        </div>`);
      }
      $body.innerHTML = parts.join('');
      bindFriendBanner();
      const heroBtn = shadow.getElementById('btn-fetch-hero');
      if (heroBtn) heroBtn.onclick = () => runFullFetch();
      const goFrBtn = shadow.getElementById('btn-go-friends');
      if (goFrBtn) {
        goFrBtn.onclick = () => {
          state.tab = 'friends';
          renderBody();
          loadFavoriteFriendsList(false);
        };
      }
      return;
    }

    if (hasValidData) {
      if (state.isFallbackVer) {
        parts.push(`<div class="alert alert-warn">ℹ️ 偵測到遊戲版本為 v${state.gameVer}，目前呢個來源（${esc(SOURCE_LABELS[state.activeSource] || state.activeSource)}）最高收錄到 ${esc(getVersionName(state.dbVer))} (v${state.dbVer})。可以試下轉去「DXRating v1 API」或「otoge-db」，或者喺下方「手動覆蓋定數」。</div>`);
      }
      if (d.estimatedCount > 0) {
        parts.push(`<div class="alert alert-warn">⚠️ B50 入面有 <b>${d.estimatedCount}</b> 首譜面未有精確官方定數（以「估算~」標示），總 Rating 可能同公式有輕微誤差。</div>`);
      }
      if (d.unknownFcapTargetCount > 0) {
        parts.push(`<div class="alert alert-warn">ℹ️ 有 <b>${d.unknownFcapTargetCount}</b> 首 B50 曲目係由「Rating 對象曲」頁面補漏擷取，嗰一頁唔顯示 AP/FC 狀態，若果佢實際係 AP，可能仲有 +1 分差異。</div>`);
      }

      const official = activeProfile?.officialRating;
      const diffHtml =
        typeof official === 'number'
          ? (() => {
              const diff = d.total - official;
              if (diff === 0) return '<span class="diff-pos">同公式完全一致 ✓</span>';
              return `公式 ${official}（<span class="${diff > 0 ? 'diff-pos' : 'diff-neg'}">${diff > 0 ? '+' : ''}${diff}</span>）`;
            })()
          : `共擷取 ${activeRawCount} 張譜面`;

      parts.push(`<div class="stats-grid">
        <div class="stat-card highlight">
          <div class="stat-label">${esc(activeProfile?.playerName || (isFriendMode ? '好友' : '玩家'))} · 總 Rating (B50)</div>
          <div class="stat-val">${d.total}</div>
          <div class="stat-sub">${diffHtml}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">舊曲 B35 (${d.oldTopCount}/${NUM_TOP_OLD})</div>
          <div class="stat-val">${d.oldSum}</div>
          <div class="stat-sub">平均 ${d.oldTopCount ? (d.oldSum / d.oldTopCount).toFixed(1) : '0.0'} / 首</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">新曲 B15 (${d.newTopCount}/${NUM_TOP_NEW})</div>
          <div class="stat-val">${d.newSum}</div>
          <div class="stat-sub">平均 ${d.newTopCount ? (d.newSum / d.newTopCount).toFixed(1) : '0.0'} / 首 · ${d.includePrevVer ? '含上一版+AP+1' : '僅本版'}</div>
        </div>
      </div>`);
    }

    // Tab + Filter Toolbar
    const showFilters = hasValidData && state.tab !== 'friends';
    parts.push(`<div class="toolbar">
      <div class="tabs">
        ${hasValidData ? `<button type="button" class="tab ${state.tab === 'b50' ? 'active' : ''}" data-tab="b50">B50 總覽</button>
        <button type="button" class="tab ${state.tab === 'new' ? 'active' : ''}" data-tab="new">新曲 (${d.newRecords.length})</button>
        <button type="button" class="tab ${state.tab === 'old' ? 'active' : ''}" data-tab="old">舊曲 (${d.oldRecords.length})</button>
        <button type="button" class="tab ${state.tab === 'all' ? 'active' : ''}" data-tab="all">全部 (${d.newRecords.length + d.oldRecords.length})</button>
        <button type="button" class="tab ${state.tab === 'suggest' ? 'active' : ''}" data-tab="suggest">推分建議</button>` : ''}
        <button type="button" class="tab ${state.tab === 'friends' ? 'active' : ''}" data-tab="friends">👥 好友 B50</button>
      </div>
      ${showFilters ? `<div class="filters">
        <input type="text" id="inp-search" placeholder="搜尋歌名..." value="${esc(state.search)}" style="width:140px" />
        <select id="sel-diff">
          <option value="all" ${state.diffFilter === 'all' ? 'selected' : ''}>全部難度</option>
          ${[0, 1, 2, 3, 4].map((df) => `<option value="${df}" ${state.diffFilter === String(df) ? 'selected' : ''}>${DIFF_TEXT[df]}</option>`).join('')}
        </select>
        ${state.tab !== 'b50' && state.tab !== 'suggest' ? `<select id="sel-sort">
          <option value="rating" ${state.sortBy === 'rating' ? 'selected' : ''}>按 R 值排序</option>
          <option value="level" ${state.sortBy === 'level' ? 'selected' : ''}>按定數排序</option>
          <option value="achv" ${state.sortBy === 'achv' ? 'selected' : ''}>按達成率排序</option>
        </select>` : ''}
        ${state.tab !== 'suggest' ? `<button type="button" class="btn" id="btn-view">${state.viewMode === 'cards' ? '☰ 表格' : '⊞ 卡片'}</button>` : ''}
      </div>` : ''}
    </div>`);

    // 獨立結果容器（搜尋輸入時只重繪呢一塊，保留 IME 組字同 drawer 展開狀態）
    parts.push(`<div id="results-area"></div>`);

    if (hasValidData && state.tab !== 'friends') {
      parts.push(`<div class="export-row">
        <button type="button" class="btn" id="btn-copy-txt">📋 複製文字版 B50</button>
        <button type="button" class="btn" id="btn-exp-json">⬇ 匯出全部 JSON</button>
        <button type="button" class="btn" id="btn-exp-dxr-top">⬇ 匯出 DXRating.net (B50)</button>
        <button type="button" class="btn" id="btn-exp-dxr-all">⬇ 匯出 DXRating.net (全部)</button>
        <button type="button" class="btn" id="btn-clear-cache" style="margin-left:auto;color:#fca5a5">🗑 清除本地快取</button>
      </div>`);

      parts.push(`<details class="drawer" ${state.overridesText ? 'open' : ''}>
        <summary>手動覆蓋定數（遇到超新曲未收錄時使用，格式同 mai-tools）</summary>
        <textarea id="txt-overrides" placeholder="每行一首，格式：歌名##dx 或 std##bas/adv/exp/mas/rem##定數&#10;例如：&#10;INTERNET OVERDOSE##dx##mas##13.5&#10;フォニイ##dx##rem##13.3">${esc(state.overridesText)}</textarea>
        <div style="margin-top:8px;display:flex;gap:8px;align-items:center">
          <button type="button" class="btn btn-primary" id="btn-apply-ov">套用並重算</button>
          <span class="meta">只會存喺本地 localStorage，重算唔需要重新擷取成績。</span>
        </div>
      </details>`);
    }

    $body.innerHTML = parts.join('');
    bindFriendBanner();
    renderResults();

    $body.querySelectorAll('.tab').forEach((btn) => {
      btn.onclick = () => {
        state.tab = btn.dataset.tab;
        renderBody();
        if (state.tab === 'friends') {
          loadFavoriteFriendsList(false);
        }
      };
    });

    const $search = shadow.getElementById('inp-search');
    if ($search) {
      let composing = false;
      $search.addEventListener('compositionstart', () => { composing = true; });
      $search.addEventListener('compositionend', (e) => {
        composing = false;
        state.search = e.target.value;
        renderResults();
      });
      $search.addEventListener('input', (e) => {
        if (composing) return;
        state.search = e.target.value;
        renderResults();
      });
    }
    const $diff = shadow.getElementById('sel-diff');
    if ($diff) $diff.onchange = (e) => { state.diffFilter = e.target.value; renderResults(); };
    const $sort = shadow.getElementById('sel-sort');
    if ($sort) $sort.onchange = (e) => { state.sortBy = e.target.value; renderResults(); };
    const $view = shadow.getElementById('btn-view');
    if ($view) {
      $view.onclick = () => {
        state.viewMode = state.viewMode === 'cards' ? 'table' : 'cards';
        savePrefs({ viewMode: state.viewMode });
        $view.textContent = state.viewMode === 'cards' ? '☰ 表格' : '⊞ 卡片';
        renderResults();
      };
    }

    const $copyBtn = shadow.getElementById('btn-copy-txt');
    if ($copyBtn) {
      $copyBtn.onclick = async () => {
        const txt = formatB50PlainText(d, state.region, state.gameVer, activeProfile);
        try {
          await navigator.clipboard.writeText(txt);
          showToast('已複製 B50 文字版到剪貼簿');
        } catch {
          const ta = document.createElement('textarea');
          ta.value = txt;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          showToast('已複製 B50 文字版到剪貼簿');
        }
      };
    }

    const $expJson = shadow.getElementById('btn-exp-json');
    if ($expJson) {
      $expJson.onclick = () => {
        const all = d.newRecords.concat(d.oldRecords).map((r) => ({
          songName: r.songName,
          chartType: r.chartType,
          difficulty: r.difficulty,
          achievement: r.achievement,
          genre: r.genre,
          level: r.level,
          isEstimated: r.isEstimated,
          fcap: r.fcap,
          rating: r.intRating,
        }));
        const prefix = isFriendMode ? `maimai-friend-${state.selectedFriend.name}` : 'maimai-scores';
        downloadFile(JSON.stringify(all, null, 2), `${prefix}-${new Date().toISOString().slice(0, 10)}.json`);
        showToast('已匯出全部成績 JSON');
      };
    }

    const exportDxr = (onlyTop) => {
      const list = onlyTop
        ? d.newRecords.slice(0, d.newTopCount).concat(d.oldRecords.slice(0, d.oldTopCount))
        : d.newRecords.concat(d.oldRecords);
      const sheets = list.map((r) => ({
        sheetId: getSheetIdForDxRatingNet(r.songName, r.genre, r.chartType, r.difficulty),
        achievementRate: r.achievement,
      }));
      downloadFile(
        JSON.stringify(sheets, null, 2),
        `dxrating-${onlyTop ? 'top' : 'all'}-${new Date().toISOString().slice(0, 10)}.json`
      );
      showToast(`已匯出 DXRating.net JSON (${onlyTop ? 'B50' : '全部'})`);
    };
    const $dxrTop = shadow.getElementById('btn-exp-dxr-top');
    const $dxrAll = shadow.getElementById('btn-exp-dxr-all');
    if ($dxrTop) $dxrTop.onclick = () => exportDxr(true);
    if ($dxrAll) $dxrAll.onclick = () => exportDxr(false);

    const $clearBtn = shadow.getElementById('btn-clear-cache');
    if ($clearBtn) {
      $clearBtn.onclick = () => {
        lsRemoveByPrefix();
        state.rawRecords = [];
        state.baseDb = null;
        state.activeSource = null;
        state.sourceUpdatedAt = null;
        state.dbFetchedAt = null;
        state.dbSongCount = 0;
        state.usedFallbackSource = false;
        state.fallbackErrors = [];
        state.isExpiredCache = false;
        state.ratingData = null;
        state.timestamp = null;
        state.overridesText = '';
        state.mode = 'self';
        state.selectedFriend = null;
        state.friendRecords = [];
        state.friendRatingData = null;
        state.friendTimestamp = null;
        state.friendCache = {};
        state.friendsList = null;
        state.notice = '';
        state.error = '';
        restorePageLevels();
        updateFab();
        render();
        showToast('已清除全部本地快取');
      };
    }

    const $applyOv = shadow.getElementById('btn-apply-ov');
    if ($applyOv) {
      $applyOv.onclick = async () => {
        state.error = '';
        state.overridesText = shadow.getElementById('txt-overrides').value || '';
        lsSet('overrides', state.overridesText);
        const appliedCount = parseManualOverrides(state.overridesText).length;
        await ensureDbAndRecalc(true);
        if (!state.error) {
          showToast(appliedCount ? `已套用 ${appliedCount} 條覆蓋並重算` : '已清除覆蓋並重算');
        }
      };
    }
  }

  function bindFriendBanner() {
    const backBtn = shadow.getElementById('btn-back-self');
    if (backBtn) {
      backBtn.onclick = () => {
        state.mode = 'self';
        state.tab = 'b50';
        state.notice = '';
        state.error = '';
        render();
      };
    }
    const refetchBtn = shadow.getElementById('btn-refetch-friend');
    if (refetchBtn && state.selectedFriend) {
      refetchBtn.onclick = () => runFriendFetch(state.selectedFriend, true);
    }
  }

  function renderResults() {
    const $res = shadow.getElementById('results-area');
    if (!$res) return;

    if (state.tab === 'friends') {
      const fParts = [];
      fParts.push(`<div class="section-head">
        <span class="section-title">最愛好友清單（maimai DX NET 只容許讀取「最愛」好友成績）</span>
        <button type="button" class="btn" id="btn-reload-friends" ${state.friendsLoading ? 'disabled' : ''}>${state.friendsLoading ? '載入中...' : '↻ 重新整理好友'}</button>
      </div>`);
      if (state.friendsError) {
        fParts.push(`<div class="alert alert-err">⚠️ ${esc(state.friendsError)}</div>`);
      } else if (state.friendsLoading) {
        fParts.push('<div style="padding:24px;text-align:center;color:#94a3b8;font-size:13px;">正在讀取你嘅最愛好友清單...</div>');
      } else if (Array.isArray(state.friendsList) && state.friendsList.length === 0) {
        fParts.push(`<div class="empty" style="padding:28px 14px">
          <h3>未搵到任何最愛好友</h3>
          <p>請先去 <a href="/maimai-mobile/friend/" style="color:#7dd3fc">maimai-NET 好友頁</a> 將想睇嘅好友加入「最愛（FAVORITE ★）」，然後返嚟撳「重新整理好友」。</p>
        </div>`);
      } else if (Array.isArray(state.friendsList)) {
        fParts.push(`<div class="friends-grid">${state.friendsList.map((f, i) => `
          <div class="friend-card">
            <div style="min-width:0">
              <div class="friend-card-name" title="${esc(f.name)}">${esc(f.name)}</div>
              <div class="friend-card-sub">${typeof f.officialRating === 'number' ? `公式 Rating：${f.officialRating}` : '最愛好友'}${state.friendCache[f.idx] ? ' · 已快取' : ''}</div>
            </div>
            <button type="button" class="btn btn-primary btn-view-friend" data-idx="${i}" ${state.loading ? 'disabled' : ''}>睇 B50</button>
          </div>
        `).join('')}</div>`);
      }
      $res.innerHTML = fParts.join('');
      const rel = shadow.getElementById('btn-reload-friends');
      if (rel) rel.onclick = () => loadFavoriteFriendsList(true);
      $res.querySelectorAll('.btn-view-friend').forEach((btn) => {
        btn.onclick = () => {
          const f = state.friendsList[parseInt(btn.dataset.idx, 10)];
          if (f) runFriendFetch(f, false);
        };
      });
      return;
    }

    const isFriendMode = state.mode === 'friend' && Boolean(state.selectedFriend);
    const d = isFriendMode ? state.friendRatingData : state.ratingData;
    if (!d || !d.newRecords) return;

    const out = [];
    if (state.tab === 'b50') {
      const b15 = filterAndSort(d.newRecords.slice(0, d.newTopCount), true);
      const b35 = filterAndSort(d.oldRecords.slice(0, d.oldTopCount), true);

      out.push(`<div class="section-head">
        <span class="section-title">新曲 B15（${d.includePrevVer ? `${esc(getVersionName(state.gameVer - 1))} / ${esc(getVersionName(state.gameVer))}` : esc(getVersionName(state.gameVer))}）</span>
        <span class="section-sub">小計 ${d.newSum} · ${b15.length} 首</span>
      </div>`);
      out.push(
        state.viewMode === 'cards'
          ? `<div class="cards-grid">${b15.map((r) => renderCard(r, r.rankNo)).join('')}</div>`
          : renderTable(b15)
      );

      out.push(`<div class="section-head" style="margin-top:18px">
        <span class="section-title">舊曲 B35</span>
        <span class="section-sub">小計 ${d.oldSum} · ${b35.length} 首</span>
      </div>`);
      out.push(
        state.viewMode === 'cards'
          ? `<div class="cards-grid">${b35.map((r) => renderCard(r, r.rankNo)).join('')}</div>`
          : renderTable(b35)
      );
    } else if (state.tab === 'new' || state.tab === 'old' || state.tab === 'all') {
      const src =
        state.tab === 'new'
          ? d.newRecords
          : state.tab === 'old'
            ? d.oldRecords
            : d.newRecords.concat(d.oldRecords);
      const list = filterAndSort(src, false);
      out.push(
        state.viewMode === 'cards'
          ? `<div class="cards-grid">${list.slice(0, 200).map((r, i) => renderCard(r, r.rankNo || i + 1, true)).join('')}</div>` +
            (list.length > 200 ? `<div style="text-align:center;color:#94a3b8;font-size:12px;margin-top:10px">卡片模式最多顯示前 200 首（目前共 ${list.length} 首），可使用搜尋或轉用表格模式。</div>` : '')
          : renderTable(list.slice(0, 400))
      );
    } else if (state.tab === 'suggest') {
      out.push(`<div class="section-head">
        <span class="section-title">新曲 B15 推分建議（性價比最高前 25 首）</span>
        <span class="section-sub">依「升分 ÷ 達成率差距」排序</span>
      </div>`);
      out.push(renderTable(filterAndSort(d.newCandidates, true).sort(
        (a, b) =>
          b.target.delta / b.target.cost - a.target.delta / a.target.cost ||
          b.target.delta - a.target.delta ||
          b.level - a.level
      ), true));
      out.push(`<div class="section-head" style="margin-top:18px">
        <span class="section-title">舊曲 B35 推分建議（性價比最高前 25 首）</span>
        <span class="section-sub">依「升分 ÷ 達成率差距」排序</span>
      </div>`);
      out.push(renderTable(filterAndSort(d.oldCandidates, true).sort(
        (a, b) =>
          b.target.delta / b.target.cost - a.target.delta / a.target.cost ||
          b.target.delta - a.target.delta ||
          b.level - a.level
      ), true));
    }
    $res.innerHTML = out.join('');
  }

  function render() {
    renderHeader();
    renderDbBar();
    renderBody();
  }

  function injectFriendPageShortcuts() {
    if (!path.startsWith('/maimai-mobile/friend/')) return;
    const makeBtn = (friend) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mai-b50-friend-btn';
      btn.textContent = '📊 睇 B50';
      btn.style.cssText =
        'margin:4px 0 4px 6px;padding:3px 9px;border-radius:999px;border:1px solid #38bdf8;background:#0f172a;color:#7dd3fc;font-size:11px;font-weight:700;cursor:pointer;vertical-align:middle;';
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        runFriendFetch(friend, false);
      };
      return btn;
    };

    if (path.startsWith('/maimai-mobile/friend/friendDetail/')) {
      const idx = new URLSearchParams(location.search).get('idx');
      const block = document.querySelector('.see_through_block');
      if (idx && block && !block.querySelector('.mai-b50-friend-btn')) {
        const name = getText(block.querySelector('.name_block')) || `好友 ${idx.slice(0, 6)}`;
        const rtTxt = getText(block.querySelector('.rating_block'));
        const rtNum = rtTxt ? parseInt(rtTxt.replace(/[^\d]/g, ''), 10) : null;
        const target = block.querySelector('.comment_block') || block;
        target.insertAdjacentElement(
          'afterbegin',
          makeBtn({ idx, name, officialRating: Number.isNaN(rtNum) ? null : rtNum })
        );
      }
      return;
    }

    if (
      path.startsWith('/maimai-mobile/friend/friendGenreVs/battleStart/') ||
      path.startsWith('/maimai-mobile/friend/friendLevelVs/battleStart/')
    ) {
      const idx = new URLSearchParams(location.search).get('idx');
      const block = document.querySelector('.friend_vs_friend_block');
      if (idx && block && !block.querySelector('.mai-b50-friend-btn')) {
        const name = getText(block.querySelector('.t_l')) || `好友 ${idx.slice(0, 6)}`;
        block.appendChild(makeBtn({ idx, name, officialRating: null }));
      }
      return;
    }

    const friends = parseFavoriteFriendsFromDoc(document);
    const icons = Array.from(document.querySelectorAll('img.friend_favorite_icon'));
    icons.forEach((icon) => {
      const card = icon.parentElement;
      if (!card || card.querySelector('.mai-b50-friend-btn')) return;
      const idxEl = card.querySelector('[name=idx]');
      const idx = idxEl ? idxEl.value : '';
      const info = friends.find((f) => f.idx === idx);
      if (!info) return;
      const target = card.querySelector('.friend_comment_block') || card.querySelector('.comment_block') || card;
      target.insertAdjacentElement('afterbegin', makeBtn(info));
    });
  }

  async function initPageEnhancements() {
    injectFriendPageShortcuts();
    if (!state.showPageConstants) return;
    const needsConstantReplace =
      path === PLAY_HISTORY_PATH ||
      path.startsWith('/maimai-mobile/record/playlogDetail/') ||
      path.startsWith('/maimai-mobile/record/music') ||
      path === RATING_TARGET_PATH ||
      path.startsWith('/maimai-mobile/friend/friendGenreVs/battleStart/') ||
      path.startsWith('/maimai-mobile/friend/friendLevelVs/battleStart/');
    if (!needsConstantReplace) return;
    try {
      const region = getRegionFromOrigin();
      const ver = await detectGameVersion();
      state.region = region;
      state.gameVer = ver;
      const dbInfo = await loadSongDatabase(ver, region, null, {
        preferredSource: state.dbSource,
        forceRefresh: false,
      });
      applyDbMeta(dbInfo);
      replacePageLevelsWithConstants(dbInfo.db, ver);
    } catch (e) {
      console.warn('[B50 Private] auto page constants failed:', e);
    }
  }

  async function toggleModal(open) {
    state.open = open;
    $backdrop.classList.toggle('open', open);
    if (open) {
      render();
      // 如果有快取但記憶體未有完整 ratingData（例如重新整理頁面後第一次打開）
      if (state.rawRecords.length && (!state.ratingData || !state.ratingData.newRecords)) {
        await ensureDbAndRecalc(true);
      }
    }
  }

  $fab.onclick = () => toggleModal(!state.open);
  $backdrop.onclick = (e) => {
    if (e.target === $backdrop) toggleModal(false);
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) {
      toggleModal(false);
    } else if (e.altKey && (e.key === 'b' || e.key === 'B')) {
      e.preventDefault();
      toggleModal(!state.open);
    }
  });

  updateFab();
  setTimeout(initPageEnhancements, 0);
})();
