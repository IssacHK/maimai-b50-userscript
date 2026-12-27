// ==UserScript==
// @name         maimai DX B50 直觀檢視器 (Private)
// @namespace    local.maimai.b50.private
// @version      2.0.2
// @description  maimai DX B50/好友 B50、零請求被動同步＋1頁差量更新、極速惰性啟動、預編譯高速曲庫、IndexedDB 封面快取秒出 PNG、單層動畫 3×3 大選單、遊玩次數排行、香港中文機舖地圖。
// @match        https://maimaidx.jp/maimai-mobile/*
// @match        https://maimaidx-eng.com/maimai-mobile/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js
// @downloadURL  https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js
// ==/UserScript==

(() => {
  'use strict';

  // --- [Module: constants.mjs] ---
// =========================================================================
// 常數與設定（同步自 myjian/mai-tools 架構，最高支援到 MAGiCAL v27）
// =========================================================================

const USERSCRIPT_VERSION = '2.0.2';
const ALLOWED_ORIGINS = ['https://maimaidx.jp', 'https://maimaidx-eng.com'];

const STORAGE_PREFIX = 'mai_b50_private_v1_';
const BOOT_META_KEY = 'boot_meta_v2';
const CLEAR_GEN_KEY = 'clear_gen_v1';
const SYNC_CHANNEL_NAME = 'mai_b50_private_sync_v1';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 小時
const PC_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 遊玩次數快取 30 日
const FETCH_DELAY_MS = 120; // 請求之間留少少間隔，避免短時間狂敲伺服器
const MAX_AUX_CACHE_BYTES = 1.4 * 1024 * 1024; // 輔助快取上限 ~1.4 MB，避免爆 Safari localStorage 配額

const REPO_RAW_BASE =
  'https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/data';
const BUNDLE_SONGS_INTL_URL = `${REPO_RAW_BASE}/songs-intl.v1.json`;
const BUNDLE_SONGS_JP_URL = `${REPO_RAW_BASE}/songs-jp.v1.json`;
const BUNDLE_DXR_META_URL = `${REPO_RAW_BASE}/dxr-meta.v1.json`;
const BUNDLE_ARCADES_URL = `${REPO_RAW_BASE}/arcades.v1.json`;
const BUNDLE_MANIFEST_URL = `${REPO_RAW_BASE}/manifest.v1.json`;

const COVER_IDB_NAME = 'mai_b50_cover_cache_v1';
const COVER_IDB_STORE = 'covers';
const COVER_IDB_MAX_ENTRIES = 600;
const COVER_IDB_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 日

const PC_COLOR_TIERS = [
  { min: 41, bg: '#7dd3fc', fg: '#0c2238' },
  { min: 21, bg: '#60a5fa', fg: '#0b1d36' },
  { min: 11, bg: '#818cf8', fg: '#ffffff' },
  { min: 6, bg: '#2dd4bf', fg: '#0b2926' },
  { min: 3, bg: '#cbd5e1', fg: '#0f172a' },
  { min: 0, bg: '#334155', fg: '#e2e8f0' },
];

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
const DIFF_KEYS = ['basic', 'advanced', 'expert', 'master', 'remaster'];
const DIFF_COLORS = ['#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#e879f9', '#ec4899'];

// DX 星星門檻（✦1–✦5 為遊戲內官方標準；✦6/✦7 為社群進階分級）
const DX_STAR_DEFS = [
  { stars: 7, minRatio: 1.0, label: '✦7 (100%)', color: '#f472b6' },
  { stars: 6, minRatio: 0.99, label: '✦6 (99%+)', color: '#c084fc' },
  { stars: 5, minRatio: 0.97, label: '✦5 (97%+)', color: '#fbbf24' },
  { stars: 4, minRatio: 0.95, label: '✦4 (95%+)', color: '#fb923c' },
  { stars: 3, minRatio: 0.93, label: '✦3 (93%+)', color: '#38bdf8' },
  { stars: 2, minRatio: 0.9, label: '✦2 (90%+)', color: '#4ade80' },
  { stars: 1, minRatio: 0.85, label: '✦1 (85%+)', color: '#94a3b8' },
  { stars: 0, minRatio: 0.0, label: '未達 ✦1 (<85%)', color: '#475569' },
];

// 名牌板版本前綴（0+1 = 真、<=12 = 舞；v27 MAGiCAL 暫不估漢字）
const PLATE_PREFIX = {
  1: '真',
  2: '超',
  3: '檄',
  4: '橙',
  5: '暁',
  6: '桃',
  7: '櫻',
  8: '紫',
  9: '菫',
  10: '白',
  11: '雪',
  12: '輝',
  13: '熊',
  14: '華',
  15: '爽',
  16: '煌',
  17: '宙',
  18: '星',
  19: '祭',
  20: '祝',
  21: '双',
  22: '宴',
  23: '鏡',
  24: '彩',
  25: '丸',
  26: '廻',
};

// 機舖地圖常用地區標籤
const COUNTRY_LABELS = {
  HK: '香港 (HK)',
  TW: '台灣 (TW)',
  JP: '日本 (JP)',
  SG: '新加坡 (SG)',
  MY: '馬來西亞 (MY)',
  CN: '中國內地 (CN)',
  KR: '韓國 (KR)',
  US: '美國 (US)',
  AU: '澳洲 (AU)',
  PH: '菲律賓 (PH)',
  ID: '印尼 (ID)',
  VN: '越南 (VN)',
  ALL: '全部地區',
};
const COUNTRY_PRIORITY = ['HK', 'TW', 'JP', 'SG', 'MY', 'CN', 'KR', 'US', 'AU', 'PH', 'ID', 'VN'];

// 香港機舖繁體中文名稱與地址對照（整理自 CRITLOG 香港機廳一覽與香港機舖資訊 Wiki；日本保留日文，外國保留英文）
const HK_ARCADE_ZH = {
  '168 GAME CENTRE': ['168遊戲機中心（牛頭角）', '九龍牛頭角道300-302號裕民中心地下', '觀塘區'],
  'ELECTRONIC PLAZA': ['電子廣場遊戲機（深水埗）', '九龍深水埗福華街130號地下及閣樓', '深水埗區'],
  'GAMEZONE(KWUN TONG PLAZA)': ['GameZone 遊戲天地（觀塘廣場）', '九龍觀塘開源道68號觀塘廣場1樓', '觀塘區'],
  'GAMEZONE(MONG KOK)': ['GameZone 遊戲天地（旺角）', '九龍旺角亞皆老街65號旺角中心第一期地庫', '油尖旺區'],
  'GOLD STAR(NATHAN ROAD)': ['金星遊戲機中心（油麻地彌敦道）', '九龍油麻地彌敦道557-559號永旺行地庫', '油尖旺區'],
  'GOLD STAR(TSUEN WAN)': ['金星遊戲機中心（荃灣）', '新界荃灣青山公路荃灣段264-298號南豐中心3樓', '荃灣區'],
  'GOLDEN ERA GAME CENTRE': ['金雞遊戲機（旺角金雞廣場）', '九龍旺角洗衣街39號金雞廣場2樓', '油尖旺區'],
  'HOLLYWOOD GAME ZONE': ['荷李活遊戲城（鑽石山）', '九龍鑽石山龍蟠街3號荷里活廣場3樓383號舖', '黃大仙區'],
  'HUNG MIN GAME CENTRE': ['紅棉遊戲機（元朗）', '新界元朗紅棉圍11-13號地下', '元朗區'],
  'IGAME(TAI PO)': ['I-Game（大埔）', '新界大埔安祥路2號大埔體育會地庫', '大埔區'],
  'INTERNATIONAL GAMES CENTRE': ['International Games Centre（西灣河太安樓）', '香港西灣河筲箕灣道57-87號太安樓地下A15、39-41號舖', '東區'],
  'JUMBO GAME': ['Jumbo Game（香港仔）', '香港香港仔舊大街82號安輝大廈地庫', '南區'],
  'LUCKY GAME CENTRE': ['幸運遊戲機中心 Lucky（佐敦）', '九龍佐敦吳松街166號鴻順大廈地下', '油尖旺區'],
  'PIK FU GAME CENTRE': ['碧富遊戲機中心（葵涌）', '新界葵涌和宜合道26-30號和宜商場LG1號舖', '葵青區'],
  'POWER CITY(TIN SHUI WAI)': ['活力城 Power City（天水圍嘉湖）', '新界天水圍天恩路12-18號嘉湖第一期地下G68-72號舖', '元朗區'],
  'RETROCITY CONCEPT': ['RETROCITY CONCEPT（尖沙咀東好時中心）', '九龍尖沙咀東麼地道63號好時中心LG23號舖', '九龍城區'],
  'SALEM GAME CENTRE': ['沙龍遊戲機中心（沙田）', '新界沙田瀝源街7號沙田娛樂城地下C2號舖', '沙田區'],
  'SATURNEY MUSIC HOUSE': ['Saturney Music House（西營盤）', '香港西營盤正街18號503a', '中西區'],
  'SILVERCORD AMUSEMENT & GAMES': ['新宿驛新港機城（尖沙咀新港中心）', '九龍尖沙咀廣東道30號新港中心地庫B03號舖', '油尖旺區'],
  'SMART GAME(WAN CHAI)': ['Smart Game（灣仔）', '香港灣仔灣仔道230號佳誠大廈地下', '灣仔區'],
  'SUPER KING GAME CENTRE': ['龍威遊戲機中心（長沙灣）', '九龍長沙灣元州街290-296號西岸國際大廈地庫', '深水埗區'],
  'TIN TIN GAME CENTRE(TUEN MUN)': ['天天遊戲機中心（屯門）', '新界屯門青柏徑5號四寶大廈地下B號舖', '屯門區'],
};

const HK_REGION_ZH = {
  'Central and Western': '中西區',
  Eastern: '東區',
  Southern: '南區',
  'Wan Chai': '灣仔區',
  'Kowloon City': '九龍城區',
  'Kwun Tong': '觀塘區',
  'Sham Shui Po': '深水埗區',
  'Wong Tai Sin': '黃大仙區',
  'Yau Tsim Mong': '油尖旺區',
  'Kwai Tsing': '葵青區',
  'Sha Tin': '沙田區',
  'Tai Po': '大埔區',
  'Tsuen Wan': '荃灣區',
  'Tuen Mun': '屯門區',
  'Yuen Long': '元朗區',
};

// 香港手動出發地（當 Safari 室內／Mac 定位唔到時，一撳即按距離排序）
const HK_REF_POINTS = [
  ['旺角', 22.3193, 114.1694],
  ['尖沙咀', 22.2976, 114.1722],
  ['油麻地 / 佐敦', 22.3095, 114.171],
  ['觀塘', 22.3122, 114.2266],
  ['鑽石山', 22.34, 114.2016],
  ['深水埗 / 長沙灣', 22.3335, 114.1591],
  ['灣仔 / 銅鑼灣', 22.2778, 114.1778],
  ['西灣河 / 太古', 22.282, 114.2216],
  ['香港仔', 22.2485, 114.1558],
  ['西營盤 / 中環', 22.2862, 114.1436],
  ['荃灣', 22.3736, 114.1179],
  ['葵涌', 22.3652, 114.1369],
  ['沙田', 22.3827, 114.1897],
  ['大埔', 22.4513, 114.1692],
  ['元朗', 22.4445, 114.0273],
  ['天水圍', 22.4576, 114.0046],
  ['屯門', 22.3953, 113.973],
];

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
const DXRATING_ARCADES_URL = 'https://miruku.dxrating.net/api/v1/arcades/venues';
const OTOGE_DB_URLS = {
  jp: 'https://raw.githubusercontent.com/zvuc/otoge-db/main/maimai/data/music-ex.json',
  intl: 'https://raw.githubusercontent.com/zvuc/otoge-db/main/maimai/data/music-ex-intl.json',
};
const SOURCE_LABELS = {
  bundle: '預編譯高速包 (Merged)',
  magic: 'myjian (magic.json)',
  dxrating: 'DXRating v1 API',
  otoge: 'otoge-db',
};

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

const FCAP_RANK = {
  FC: 1,
  'FC+': 2,
  AP: 3,
  'AP+': 4,
};

const SYNC_RANK = {
  SYNC: 1,
  FS: 2,
  'FS+': 3,
  FSD: 4,
  'FSD+': 5,
};

  // --- [Module: utils.mjs] ---
let dynamicVersionNames = [];

function setDynamicVersionNames(names) {
  if (Array.isArray(names) && names.length) {
    dynamicVersionNames = names;
  }
}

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function scheduleIdle(fn, timeout = 250) {
  if (typeof requestIdleCallback === 'function') {
    return { kind: 'idle', id: requestIdleCallback(fn, { timeout }) };
  }
  return { kind: 'timeout', id: setTimeout(fn, 60) };
}

function cancelIdle(handle) {
  if (!handle) return;
  if (typeof handle === 'object') {
    if (handle.kind === 'idle' && typeof cancelIdleCallback === 'function') {
      cancelIdleCallback(handle.id);
    } else if (handle.kind === 'timeout') {
      clearTimeout(handle.id);
    }
    return;
  }
  clearTimeout(handle);
}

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

function getRegionFromOrigin(origin = typeof location !== 'undefined' ? location.origin : '') {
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

function getRecordKey(rec) {
  if (rec && rec._key) return rec._key;
  const k = getSongKey(rec.songName, rec.genre, rec.chartType, rec.difficulty);
  if (rec && typeof rec === 'object') rec._key = k;
  return k;
}

function getSheetIdForDxRatingNet(name, genre, chartType, difficulty) {
  const ct = chartType === ChartType.DX ? 'dx' : 'std';
  const df = DIFF_KEYS[difficulty] || 'master';
  let title = name;
  if (name === 'Link' && String(genre || '').includes('maimai')) {
    title = 'Link (2)';
  }
  return `${title}__dxrt__${ct}__dxrt__${df}`;
}

function getArcadeSongLink(title, chartType, difficulty) {
  const params = new URLSearchParams({
    title: String(title || ''),
    type: chartType === ChartType.DX ? 'dx' : 'std',
    difficulty: DIFF_KEYS[difficulty] || 'master',
  });
  return `https://arcade-songs.zetaraku.dev/maimai/?${params.toString()}`;
}

function getMinConstant(gameVer, officialLv) {
  if (!officialLv) return 1;
  const s = String(officialLv).trim();
  const base = parseInt(s, 10);
  if (Number.isNaN(base)) return 1;
  const plus = gameVer > GameVersion.BUDDiES ? 0.6 : 0.7;
  return s.endsWith('+') ? base + plus : base;
}

function getRankIndex(achv) {
  return RANK_DEFS.findIndex((r) => achv >= r.minAchv);
}

function getRankByAchv(achv) {
  const idx = getRankIndex(achv);
  return idx >= 0 ? RANK_DEFS[idx] : RANK_DEFS[RANK_DEFS.length - 1];
}

function getRating(level, achv) {
  const clamped = Math.min(achv, RANK_SSS_PLUS.minAchv);
  const rank = getRankByAchv(clamped);
  if (!rank) return 0;
  if (rank.maxAchv && rank.maxFactor && Math.floor(clamped * 10000) === Math.floor(rank.maxAchv * 10000)) {
    return level * rank.maxAchv * rank.maxFactor;
  }
  return level * clamped * rank.factor;
}

function formatTime(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return String(ts);
  }
}

function pickLocalized(obj) {
  if (!obj || typeof obj !== 'object') return '';
  return obj['zh-Hans'] || obj.ja || obj.en || Object.values(obj).find((v) => typeof v === 'string') || '';
}

function formatTagDescHtml(rawStr) {
  if (!rawStr) return '';
  return esc(rawStr)
    .replace(/~~([^~]+)~~/g, '<del class="tag-del">$1</del>')
    .replace(/\n+/g, '<br/>');
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getPlayCountTier(pc) {
  for (const tier of PC_COLOR_TIERS) {
    if (pc >= tier.min) return tier;
  }
  return PC_COLOR_TIERS[PC_COLOR_TIERS.length - 1];
}

function normalizeArcadeKey(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/[＆&]/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function localizeArcadeVenue(v) {
  if (!v || v.c !== 'HK') {
    return {
      displayName: v?.n || '',
      subEnName: '',
      displayAddr: v?.a || '',
      displayRegion: v?.r || '',
    };
  }
  const zh = HK_ARCADE_ZH[normalizeArcadeKey(v.n)];
  if (zh) {
    const hasZhChars = /[\u4e00-\u9fff]/.test(zh[0]);
    return {
      displayName: zh[0],
      subEnName: hasZhChars && zh[0].toLowerCase() !== String(v.n || '').toLowerCase() ? v.n : '',
      displayAddr: zh[1] || v.a || '',
      displayRegion: zh[2] || HK_REGION_ZH[v.r] || v.r || '',
    };
  }
  return {
    displayName: v.n || '',
    subEnName: '',
    displayAddr: v.a || '',
    displayRegion: HK_REGION_ZH[v.r] || v.r || '',
  };
}

function indexArcadeVenues(venues) {
  if (!Array.isArray(venues)) return [];
  return venues.map((v) => {
    if (v && v._loc && typeof v._searchHay === 'string') return v;
    const loc = localizeArcadeVenue(v);
    const searchHay = `${loc.displayName} ${loc.displayAddr} ${loc.displayRegion} ${v?.n || ''} ${v?.r || ''} ${v?.a || ''}`.toLowerCase();
    return { ...v, _loc: loc, _searchHay: searchHay };
  });
}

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

function getDxStars(ratio) {
  if (typeof ratio !== 'number' || Number.isNaN(ratio)) return 0;
  for (const def of DX_STAR_DEFS) {
    if (ratio >= def.minRatio) return def.stars;
  }
  return 0;
}

function getOfficialLevelBucket(absLv, gameVer) {
  const val = Math.abs(Number(absLv) || 0);
  if (val <= 0) return null;
  const base = Math.floor(val + 1e-6);
  const frac = val - base;
  const plusThreshold = gameVer > GameVersion.BUDDiES ? 0.6 : 0.7;
  if (base >= 15) return '15';
  return frac >= plusThreshold - 1e-4 ? `${base}+` : `${base}`;
}

function pickBetterFcap(a, b) {
  const ra = a ? FCAP_RANK[a] || 0 : 0;
  const rb = b ? FCAP_RANK[b] || 0 : 0;
  return rb > ra ? b : a || null;
}

function pickBetterSync(a, b) {
  const ra = a ? SYNC_RANK[a] || 0 : 0;
  const rb = b ? SYNC_RANK[b] || 0 : 0;
  return rb > ra ? b : a || null;
}

function pickBetterDxScore(a, b) {
  if (!a || !(a.max > 0)) return b && b.max > 0 ? b : null;
  if (!b || !(b.max > 0)) return a;
  return b.player > a.player ? b : a;
}

// 解析 maimai-NET playlog 時間字串（日本時間 UTC+9）："2026/12/25 16:40"
function parseMaimaiPlayDate(dateStr) {
  if (!dateStr) return 0;
  const m = String(dateStr).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/);
  if (!m) return 0;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10) - 1;
  const d = parseInt(m[3], 10);
  const h = parseInt(m[4], 10);
  const mi = parseInt(m[5], 10);
  // 日本標準時間 JST (UTC+9) 轉 UTC epoch ms
  return Date.UTC(y, mo, d, h - 9, mi, 0, 0);
}

function parseManualOverrides(input) {
  if (!input) return [];
  const results = [];
  for (const rawLine of input.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('##');
    if (parts.length !== 4) continue;
    const name = parts[0].trim();
    const ctStr = parts[1].trim().toLowerCase();
    const diffStr = parts[2].trim().toLowerCase();
    const level = parseFloat(parts[3].trim());
    const diff = DIFF_SHORT.findIndex((d) => d.toLowerCase() === diffStr);
    if (!name || diff < 0 || diff > 4 || !(level > 0)) continue;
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

function fnv1aHex(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function buildPlayerScopeKey(region, identity = {}) {
  const reg = region === 'jp' ? 'jp' : 'intl';
  const rawId = typeof identity?.playerId === 'string' ? identity.playerId.trim() : '';
  if (rawId) {
    return `${reg}_id_${fnv1aHex(rawId)}${fnv1aHex(rawId, 0x9e3779b9)}`;
  }
  const rawName = typeof identity?.playerName === 'string' ? identity.playerName.trim() : '';
  if (!rawName) return null;
  const normalized = typeof rawName.normalize === 'function' ? rawName.normalize('NFC') : rawName;
  return `${reg}_n_${fnv1aHex(normalized)}${fnv1aHex(normalized, 0x9e3779b9)}_${normalized.length}`;
}

function isThirdPartyCoverUrl(url, sameOrigin = typeof location !== 'undefined' ? location.origin : '') {
  const s = String(url || '').trim();
  if (!s) return false;
  if (s.startsWith('/maimai-mobile/') || s.startsWith('data:') || s.startsWith('blob:')) return false;
  if (sameOrigin && s.startsWith(`${sameOrigin}/maimai-mobile/`)) return false;
  return /^https?:\/\//i.test(s) || s.startsWith('//');
}

function filterCoverUrls(
  coverUrls,
  allowThirdParty = true,
  sameOrigin = typeof location !== 'undefined' ? location.origin : ''
) {
  const cu = coverUrls && typeof coverUrls === 'object' ? coverUrls : {};
  if (allowThirdParty) return cu;
  const allowed = [cu.primary, cu.fallback, cu.fallback2].filter(
    (u) => Boolean(u) && !isThirdPartyCoverUrl(u, sameOrigin)
  );
  return {
    primary: allowed[0] || '',
    fallback: allowed[1] || '',
    fallback2: allowed[2] || '',
  };
}

async function copyTextWithFallback(
  text,
  doc = typeof document !== 'undefined' ? document : null,
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  const value = String(text ?? '');
  if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(value);
      return { ok: true, method: 'clipboard' };
    } catch {}
  }
  if (!doc || !doc.body || typeof doc.createElement !== 'function') {
    return { ok: false, method: 'none' };
  }
  let ta = null;
  try {
    ta = doc.createElement('textarea');
    ta.value = value;
    ta.readOnly = true;
    if (typeof ta.setAttribute === 'function') {
      ta.setAttribute('readonly', '');
      ta.setAttribute('aria-hidden', 'true');
    }
    if (ta.style) {
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '-9999px';
      ta.style.width = '1px';
      ta.style.height = '1px';
      ta.style.opacity = '0';
      ta.style.fontSize = '16px';
      ta.style.pointerEvents = 'none';
    }
    doc.body.appendChild(ta);
    if (typeof ta.focus === 'function') {
      try {
        ta.focus({ preventScroll: true });
      } catch {
        ta.focus();
      }
    }
    if (typeof ta.select === 'function') ta.select();
    if (typeof ta.setSelectionRange === 'function') {
      try {
        ta.setSelectionRange(0, value.length);
      } catch {}
    }
    const ok = typeof doc.execCommand === 'function' ? Boolean(doc.execCommand('copy')) : false;
    return { ok, method: ok ? 'execCommand' : 'none' };
  } catch {
    return { ok: false, method: 'none' };
  } finally {
    if (ta && typeof ta.remove === 'function') {
      try {
        ta.remove();
      } catch {}
    }
  }
}

function isTimestampFresh(ts, now = Date.now(), ttlMs = PC_CACHE_TTL_MS) {
  return typeof ts === 'number' && ts > 0 && now - ts < ttlMs;
}

function pruneExpiredPlayCounts(
  playCounts,
  now = Date.now(),
  ttlMs = PC_CACHE_TTL_MS,
  records = null,
  wrapperFresh = true,
  fallbackTs = 0
) {
  if (!playCounts || typeof playCounts !== 'object' || !wrapperFresh) {
    return { byKey: {}, byIdx: {}, keyTs: {}, prunedCount: 1 };
  }
  const srcByKey = playCounts.byKey && typeof playCounts.byKey === 'object' ? playCounts.byKey : {};
  const srcByIdx = playCounts.byIdx && typeof playCounts.byIdx === 'object' ? playCounts.byIdx : {};
  const srcKeyTs = playCounts.keyTs && typeof playCounts.keyTs === 'object' ? playCounts.keyTs : {};
  const byIdx = {};
  const expiredIdxSet = new Set();
  const validIdxSet = new Set();
  let prunedCount = 0;

  for (const [idx, ts] of Object.entries(srcByIdx)) {
    if (isTimestampFresh(ts, now, ttlMs)) {
      byIdx[idx] = ts;
      validIdxSet.add(idx);
    } else {
      expiredIdxSet.add(idx);
      prunedCount++;
    }
  }

  // 若提供 records，建立 key -> idx 對應，方便清除已過期 idx 對應嘅 byKey 舊項目
  const keyToIdx = new Map();
  if (Array.isArray(records)) {
    for (const r of records) {
      if (r && r.idx) {
        keyToIdx.set(getRecordKey(r), r.idx);
      }
    }
  }

  const byKey = {};
  const keyTs = {};
  for (const [k, val] of Object.entries(srcByKey)) {
    if (!Array.isArray(val) || typeof val[0] !== 'number') {
      prunedCount++;
      continue;
    }
    const explicitTs = typeof srcKeyTs[k] === 'number' ? srcKeyTs[k] : 0;
    if (explicitTs > 0) {
      if (isTimestampFresh(explicitTs, now, ttlMs)) {
        byKey[k] = val;
        keyTs[k] = explicitTs;
      } else {
        prunedCount++;
      }
      continue;
    }
    const linkedIdx = keyToIdx.get(k);
    if (linkedIdx) {
      if (expiredIdxSet.has(linkedIdx)) {
        prunedCount++;
        continue;
      }
      if (validIdxSet.has(linkedIdx)) {
        byKey[k] = val;
        keyTs[k] = byIdx[linkedIdx];
        continue;
      }
    }
    // 舊版無 keyTs 快取且包裝尚未過期：沿用 fallbackTs（唔會自動續期）
    if (fallbackTs > 0) {
      if (isTimestampFresh(fallbackTs, now, ttlMs)) {
        byKey[k] = val;
        keyTs[k] = fallbackTs;
      } else {
        prunedCount++;
      }
    } else {
      byKey[k] = val;
    }
  }
  return { byKey, byIdx, keyTs, prunedCount };
}

function computePlayCountsCacheExpireAt(playCounts, now = Date.now(), ttlMs = PC_CACHE_TTL_MS) {
  let maxTs = 0;
  const check = (map) => {
    if (!map || typeof map !== 'object') return;
    for (const ts of Object.values(map)) {
      if (typeof ts === 'number' && ts > maxTs) maxTs = ts;
    }
  };
  check(playCounts?.byIdx);
  check(playCounts?.keyTs);
  if (maxTs > 0) return maxTs + ttlMs;
  return now + ttlMs;
}

  // --- [Module: storage.mjs] ---
let cacheEpoch = 0;

function readPersistedClearGen() {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(STORAGE_PREFIX + CLEAR_GEN_KEY);
    if (raw === null) return 0;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writePersistedClearGen(val) {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(STORAGE_PREFIX + CLEAR_GEN_KEY, String(val));
    return true;
  } catch {
    return false;
  }
}

function syncCacheEpochFromStorage() {
  const persisted = readPersistedClearGen();
  const changed = persisted > cacheEpoch;
  if (changed) cacheEpoch = persisted;
  return { epoch: cacheEpoch, changed };
}

function getCacheEpoch() {
  const persisted = readPersistedClearGen();
  if (persisted > cacheEpoch) cacheEpoch = persisted;
  return cacheEpoch;
}

function bumpCacheEpoch({ persist = false } = {}) {
  const base = Math.max(cacheEpoch, readPersistedClearGen());
  cacheEpoch = base + 1;
  if (persist) {
    writePersistedClearGen(cacheEpoch);
  }
  return cacheEpoch;
}

function isCurrentCacheEpoch(epoch) {
  const persisted = readPersistedClearGen();
  if (persisted > cacheEpoch) cacheEpoch = persisted;
  return epoch === cacheEpoch;
}

function lsGet(key, fallback = null) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function lsSet(key, val, guardEpoch = null) {
  if (guardEpoch !== null && !isCurrentCacheEpoch(guardEpoch)) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(val));
    return true;
  } catch (e) {
    console.warn('[B50 Private] localStorage write failed:', e);
    return false;
  }
}

function lsRemove(key, guardEpoch = null) {
  if (guardEpoch !== null && !isCurrentCacheEpoch(guardEpoch)) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.removeItem(STORAGE_PREFIX + key);
    return true;
  } catch {
    return false;
  }
}

function lsRemoveByPrefix({ preserveClearGen = true } = {}) {
  try {
    if (typeof localStorage === 'undefined') return false;
    const clearGenFullKey = STORAGE_PREFIX + CLEAR_GEN_KEY;
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
      if (preserveClearGen && k === clearGenFullKey) continue;
      toRemove.push(k);
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
    return true;
  } catch {
    return false;
  }
}

function loadCachedWithTTL(key) {
  const entry = lsGet(key);
  if (!entry || typeof entry !== 'object') return null;
  if (entry.expireAt && entry.expireAt > Date.now() && entry.data !== undefined && entry.data !== null) {
    return { data: entry.data, fresh: true, expireAt: entry.expireAt };
  }
  if (entry.data !== undefined && entry.data !== null) {
    return { data: entry.data, fresh: false, expireAt: entry.expireAt || 0 };
  }
  return null;
}

function saveCachedWithTTL(key, data, ttlMs = CACHE_TTL_MS, guardEpoch = null) {
  return lsSet(key, { data, expireAt: Date.now() + ttlMs }, guardEpoch);
}

function saveCachedWithSizeGuard(
  key,
  data,
  ttlMs = CACHE_TTL_MS,
  maxBytes = MAX_AUX_CACHE_BYTES,
  guardEpoch = null,
  explicitExpireAt = null
) {
  if (guardEpoch !== null && !isCurrentCacheEpoch(guardEpoch)) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    const expireAt = typeof explicitExpireAt === 'number' ? explicitExpireAt : Date.now() + ttlMs;
    const payload = JSON.stringify({ data, expireAt });
    if (payload.length > maxBytes) {
      console.warn(
        `[B50 Private] skipping localStorage cache for ${key} (${Math.round(payload.length / 1024)} KB > limit)`
      );
      return false;
    }
    localStorage.setItem(STORAGE_PREFIX + key, payload);
    return true;
  } catch (e) {
    console.warn('[B50 Private] localStorage write failed:', e);
    return false;
  }
}

// =========================================================================
// 玩家獨立命名空間（避免切換帳號時混合不同玩家嘅成績、遊玩次數與覆蓋設定）
// =========================================================================

function getScopedStorageKey(baseKey, scopeId) {
  if (!scopeId) return baseKey;
  return `${baseKey}__p_${scopeId}`;
}

function listStoredPlayerScopes() {
  const results = [];
  try {
    if (typeof localStorage === 'undefined') return results;
    const prefix = `${STORAGE_PREFIX}scores__p_`;
    for (let i = 0; i < localStorage.length; i++) {
      const fullKey = localStorage.key(i);
      if (!fullKey || !fullKey.startsWith(prefix)) continue;
      const scopeId = fullKey.slice(prefix.length);
      if (!scopeId) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(fullKey) || 'null');
        if (!parsed || !Array.isArray(parsed.records)) continue;
        results.push({
          scopeId,
          playerName: parsed.profile?.playerName || null,
          region: parsed.region || (scopeId.startsWith('jp_') || scopeId === 'legacy_jp' ? 'jp' : 'intl'),
          recordCount: parsed.records.length,
          total: typeof parsed.summary?.total === 'number' ? parsed.summary.total : null,
          timestamp: parsed.timestamp || null,
          isLegacy: scopeId.startsWith('legacy_'),
          isManualSlot: scopeId.includes('_slot_'),
        });
      } catch {}
    }
  } catch {}
  results.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  return results;
}

function migrateLegacyUnscopedPlayerData(buildScopeFn, defaultRegion = 'intl') {
  const legacyScores = lsGet('scores', null);
  const legacyPc = lsGet('play_counts_v1', null);
  const legacyOverrides = lsGet('overrides', null);
  const hasLegacyScores = Boolean(legacyScores && Array.isArray(legacyScores.records) && legacyScores.records.length);
  const hasLegacyPc = Boolean(legacyPc && typeof legacyPc === 'object' && legacyPc.data?.byKey);
  const hasLegacyOverrides = typeof legacyOverrides === 'string' && legacyOverrides.trim().length > 0;
  if (!hasLegacyScores && !hasLegacyPc && !hasLegacyOverrides) {
    return { migrated: false, scopeId: null, isUnnamed: false };
  }

  const reg = (legacyScores && legacyScores.region) || defaultRegion || 'intl';
  const legacyName = legacyScores?.profile?.playerName || null;
  const legacyId = legacyScores?.profile?.playerId || null;
  const isUnnamed = !legacyId && !legacyName;
  const scopeId = isUnnamed
    ? `legacy_${reg === 'jp' ? 'jp' : 'intl'}`
    : buildScopeFn(reg, { playerId: legacyId, playerName: legacyName });

  let allOk = true;
  const toRemove = [];
  if (hasLegacyScores) {
    const targetScoresKey = getScopedStorageKey('scores', scopeId);
    if (!lsGet(targetScoresKey, null)) {
      const ok = lsSet(targetScoresKey, legacyScores);
      allOk = ok && allOk;
      if (ok) toRemove.push('scores');
    } else {
      toRemove.push('scores');
    }
  }
  if (hasLegacyPc) {
    const targetPcKey = getScopedStorageKey('play_counts_v1', scopeId);
    if (!lsGet(targetPcKey, null)) {
      const ok = lsSet(targetPcKey, legacyPc);
      allOk = ok && allOk;
      if (ok) toRemove.push('play_counts_v1');
    } else {
      toRemove.push('play_counts_v1');
    }
  }
  if (hasLegacyOverrides) {
    const targetOvKey = getScopedStorageKey('overrides', scopeId);
    if (lsGet(targetOvKey, null) === null) {
      const ok = lsSet(targetOvKey, legacyOverrides);
      allOk = ok && allOk;
      if (ok) toRemove.push('overrides');
    } else {
      toRemove.push('overrides');
    }
  }
  if (allOk) {
    toRemove.forEach((k) => lsRemove(k));
  }
  return { migrated: allOk, scopeId, isUnnamed };
}

// =========================================================================
// 方案 B：極輕量啟動摘要（< 300 Bytes，免開頁反序列化 MB 級成績與曲庫）
// =========================================================================

function loadBootMeta(defaultRegion) {
  const fast = lsGet(BOOT_META_KEY, null);
  if (fast && typeof fast === 'object') {
    return fast;
  }
  // 首次由 v1.9.0 / v2.0.0 升級時自動一次性遷移摘要，之後開頁零大 JSON 解析
  const prefs = lsGet('prefs', {}) || {};
  const scores = lsGet('scores', null);
  const migrated = {
    total: typeof scores?.summary?.total === 'number' ? scores.summary.total : null,
    showPageConstants: prefs.showPageConstants !== false,
    loadThirdPartyCovers: prefs.loadThirdPartyCovers !== false,
    dbSource: prefs.dbSource || 'auto',
    region: scores?.region || defaultRegion || 'intl',
    gameVer: scores?.gameVer || null,
    activePlayerScope: null,
  };
  lsSet(BOOT_META_KEY, migrated);
  return migrated;
}

function trySaveBootMeta(patch, guardEpoch = null) {
  if (guardEpoch !== null && !isCurrentCacheEpoch(guardEpoch)) {
    return { ok: false, data: null };
  }
  const cur = lsGet(BOOT_META_KEY, {}) || {};
  const next = { ...cur, ...patch };
  const ok = lsSet(BOOT_META_KEY, next, guardEpoch);
  return { ok, data: next };
}

function saveBootMeta(patch, guardEpoch = null) {
  return trySaveBootMeta(patch, guardEpoch).data;
}

  // --- [Module: db.mjs] ---
let nextDbRev = 1;
const EMPTY_SET = new Set();

class SongDatabase {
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

function createDbOverlay(baseDb, overridesText) {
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

function decorateDxrMetaWithSearchIndex(meta) {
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

function extractDxrMeta(raw) {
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

function extractArcades(raw) {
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

// 方案 D：預編譯資料包建置融合函式（合併 magic 精確定數 + regionInfo + otoge 封面 ico + dxrating 封面與新曲補漏）
function buildMergedSongBundle({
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

function getSourceOrder(preferred, gameVer = LATEST_DB_VERSION) {
  if (preferred === 'magic') return ['magic', 'bundle', 'dxrating', 'otoge'];
  if (preferred === 'dxrating') return ['dxrating', 'bundle', 'magic', 'otoge'];
  if (preferred === 'otoge') return ['otoge', 'bundle', 'dxrating', 'magic'];
  if (gameVer < LATEST_DB_VERSION && MAGIC_URLS[gameVer]) {
    return ['magic', 'dxrating', 'otoge'];
  }
  return ['bundle', 'magic', 'dxrating', 'otoge'];
}

async function loadSongDatabase(gameVer, region, onStatus, options = {}) {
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
async function fetchDxrMetaFast(forceRefresh = false, shouldPersist = null) {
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
async function fetchArcadesFast(forceRefresh = false, shouldPersist = null) {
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

  // --- [Module: scraper.mjs] ---
let domParser = typeof DOMParser !== 'undefined' ? new DOMParser() : null;

function parseHtmlDocument(html) {
  if (!domParser && typeof DOMParser !== 'undefined') {
    domParser = new DOMParser();
  }
  if (!domParser) {
    throw new Error('當前環境未提供 DOMParser');
  }
  return domParser.parseFromString(html, 'text/html');
}

function isValidScoreListDoc(doc) {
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

async function fetchPage(url) {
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

function extractProfileFromDoc(doc, currentPath = '') {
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

function readVersionFromDoc(doc) {
  if (!doc || !doc.querySelector) return null;
  const opt = doc.querySelector('select[name=version] option:last-of-type');
  if (opt) {
    const v = parseInt(opt.value, 10);
    if (!Number.isNaN(v)) return v;
  }
  return null;
}

async function detectGameVersion(currentDoc = typeof document !== 'undefined' ? document : null) {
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

function clearScraperCaches() {
  genreByIdxCache.clear();
}

async function fetchSongGenreByIdx(idx) {
  if (genreByIdxCache.has(idx)) return genreByIdxCache.get(idx);
  const startEpoch = getCacheEpoch();
  await sleep(FETCH_DELAY_MS);
  const doc = await fetchPage(`/maimai-mobile/record/musicDetail/?idx=${encodeURIComponent(idx)}`);
  const genre = getText(doc.querySelector('.t_r.blue'));
  if (isCurrentCacheEpoch(startEpoch)) genreByIdxCache.set(idx, genre);
  return genre;
}

function extractPlaylogDxScore(row) {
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

function extractPlaylogDateStr(row) {
  const sub = row.querySelector('.sub_title');
  if (!sub) return '';
  const txt = sub.children && sub.children[1] ? getText(sub.children[1]) : getText(sub);
  const m = txt.match(/\d{4}\/\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/);
  return m ? m[0].replace(/\s+/g, ' ') : '';
}

// 方案 A：完整解析 /maimai-mobile/record/ 最近 50 場（包含時間戳、SYNC、DX Score、New Record 標記）
function parsePlaylogRowsFromDoc(doc, gameVer) {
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

async function fetchRecentPlays(gameVer, visitedKeys, preloadedDoc = null) {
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

function parseDifficultyScoresFromDoc(doc, difficulty, gameVer, visitedKeys = null, backfillMap = null) {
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

async function fetchDifficultyScores(difficulty, url, gameVer, visitedKeys, backfillMap = null, preloadedDoc = null) {
  const doc = preloadedDoc || (await fetchPage(url));
  if (!isValidScoreListDoc(doc)) {
    throw new Error(`難度頁面結構異常（${DIFF_TEXT[difficulty] || difficulty}），已保留原有成績避免覆蓋。`);
  }
  return parseDifficultyScoresFromDoc(doc, difficulty, gameVer, visitedKeys, backfillMap);
}

async function parseRatingTargetFromDoc(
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

async function fetchRatingTargetFallback(gameVer, visitedKeys, backfillMap = null, currentDoc = null) {
  const doc = currentDoc || (await fetchPage(RATING_TARGET_PATH));
  return parseRatingTargetFromDoc(doc, gameVer, visitedKeys, backfillMap);
}

function parseMusicDetailPlayCounts(doc) {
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

function extractMusicDetailIdentity(doc) {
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

async function fetchFavoriteFriends(currentPath = '', currentDoc = null) {
  if (currentPath === FRIEND_LIST_PATH && currentDoc) {
    return parseFavoriteFriendsFromDoc(currentDoc);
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

function restorePageLevels(doc = typeof document !== 'undefined' ? document : null) {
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

function replacePageLevelsWithConstants(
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

  // --- [Module: delta-sync.mjs] ---
// =========================================================================
// 方案 A：差量同步（Delta Sync）＋ 零請求被動合併 ＋ 遊玩次數智慧累加引擎
// =========================================================================

const MAX_SEEN_FINGERPRINTS = 120;

function buildPlaylogCursor(playlogs, prevCursor = null) {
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
function mergePlaylogsIntoState({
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
function mergeScorePageIntoRecords(existingRecords, pageRecords) {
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
function verifyDeltaConsistency({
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
function validateFullSyncSnapshot({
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

  // --- [Module: rating.mjs] ---
function compareByRating(a, b) {
  return b.rating - a.rating || b.level - a.level || b.achievement - a.achievement;
}

function matchesSongQuery(rec, lowerQuery, dxrMeta = null) {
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

const UNPLAYED_RANK_TARGETS = [
  { achv: 97.0, title: 'S' },
  { achv: 98.0, title: 'S+' },
  { achv: 99.0, title: 'SS' },
  { achv: 99.5, title: 'SS+' },
  { achv: 100.0, title: 'SSS' },
  { achv: 100.5, title: 'SSS+' },
];

// 從曲庫搵出從未玩過、而且達到玩家 B15/B35 門檻評價就可以進榜推分嘅譜面
function computeUnplayedCandidates(db, playedKeySet, newFloor, oldFloor, region, gameVer, includePrevVer) {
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
    unplayedNewCandidates: unplayedNew,
    unplayedOldCandidates: unplayedOld,
    unplayedNewTotal: unplayedNew.length,
    unplayedOldTotal: unplayedOld.length,
  };
}

// 方案 B：零深拷貝 analyzeRating + 惰性 Memoize 未玩候選曲與已玩候選曲
function analyzeRating(baseDb, rawRecords, region, gameVer, overridesText) {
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

  // --- [Module: stats.mjs] ---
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

function getPlateOptions(maxVer) {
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

function getPlateShortTitle(plateKey) {
  if (plateKey === 'mai') return '舞';
  const v = parseInt(plateKey, 10);
  return PLATE_PREFIX[v] || getVersionName(v);
}

function buildLevelBoardData(baseDb, records, region, gameVer, targetBucket) {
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

function matchPlateRecords(baseDb, records, region, gameVer, plateKey) {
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

function computeLevelRankMatrix(baseDb, records, region, gameVer, showLowLevels) {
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

function computeDxStarStats(records) {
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

function computeTagStats(records, dxrMeta) {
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

function extractSheetMeta(dxrMeta, rec) {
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

function extractAliasesForSong(dxrMeta, songName) {
  if (!dxrMeta || !dxrMeta.aliasesBySong || !songName) return [];
  const list = dxrMeta.aliasesBySong[normalizeSongName(songName)];
  return Array.isArray(list) ? list : [];
}

  // --- [Module: cover-cache.mjs] ---
// =========================================================================
// 方案 C：三層封面圖庫（記憶體 ImageBitmap 池 → IndexedDB Blob 持久化 → 智慧 CORS 請求）
// =========================================================================

const memoryCoverMap = new Map();
const inflightCoverMap = new Map();
const failedUrlSet = new Set();
const activeFetchEntries = new Set();
const activeImageEntries = new Set();
let idbPromise = null;
let idbWriteCount = 0;
let coverCacheEpoch = 0;
let prewarmRunning = false;
let prewarmIdleHandle = null;
let prewarmSession = null;

function getCoverCacheEpoch() {
  return coverCacheEpoch;
}

function createCoverLoadSession({
  allowThirdParty = true,
  sameOrigin,
  isThirdPartyAllowed = null,
  isCancelled = null,
  isGlobalEpochValid = null,
} = {}) {
  const capturedEpoch = coverCacheEpoch;
  let cancelled = false;
  const sessionAbortCtrls = new Set();
  const sessionImgCancels = new Set();

  const canProceed = () =>
    !cancelled &&
    capturedEpoch === coverCacheEpoch &&
    (typeof isGlobalEpochValid !== 'function' || Boolean(isGlobalEpochValid())) &&
    (typeof isCancelled !== 'function' || !isCancelled());

  const canUseThirdParty = () =>
    typeof isThirdPartyAllowed === 'function'
      ? Boolean(isThirdPartyAllowed())
      : Boolean(allowThirdParty);

  const filterUrls = (urls) => {
    const tp = canUseThirdParty();
    return (Array.isArray(urls) ? urls : [urls])
      .filter(Boolean)
      .filter((u) => tp || !isThirdPartyCoverUrl(u, sameOrigin));
  };

  return {
    epoch: capturedEpoch,
    sameOrigin,
    canProceed,
    canUseThirdParty,
    filterUrls,
    isUrlAllowed(url) {
      if (!url) return false;
      return canUseThirdParty() || !isThirdPartyCoverUrl(url, sameOrigin);
    },
    registerFetch(ctrl) {
      if (ctrl) sessionAbortCtrls.add(ctrl);
    },
    unregisterFetch(ctrl) {
      if (ctrl) sessionAbortCtrls.delete(ctrl);
    },
    registerImage(cancelFn) {
      if (cancelFn) sessionImgCancels.add(cancelFn);
    },
    unregisterImage(cancelFn) {
      if (cancelFn) sessionImgCancels.delete(cancelFn);
    },
    cancel() {
      cancelled = true;
      sessionAbortCtrls.forEach((ctrl) => {
        try { ctrl.abort(); } catch {}
      });
      sessionAbortCtrls.clear();
      sessionImgCancels.forEach((fn) => {
        try { fn(); } catch {}
      });
      sessionImgCancels.clear();
    },
  };
}

function cancelCoverPrewarm() {
  prewarmRunning = false;
  if (prewarmSession) {
    prewarmSession.cancel();
    prewarmSession = null;
  }
  if (prewarmIdleHandle) {
    cancelIdle(prewarmIdleHandle);
    prewarmIdleHandle = null;
  }
}

function abortActiveThirdPartyCoverRequests() {
  activeFetchEntries.forEach((entry) => {
    if (entry.isThirdParty) {
      try { entry.ctrl.abort(); } catch {}
    }
  });
  activeImageEntries.forEach((entry) => {
    if (entry.isThirdParty) {
      try { entry.cancel(); } catch {}
    }
  });
}

function abortActiveCoverRequests() {
  activeFetchEntries.forEach((entry) => {
    try { entry.ctrl.abort(); } catch {}
  });
  activeFetchEntries.clear();
  activeImageEntries.forEach((entry) => {
    try { entry.cancel(); } catch {}
  });
  activeImageEntries.clear();
}

function getCoverIdFromUrls(urls) {
  return urls[0] || '';
}

function openCoverIdb() {
  if (typeof indexedDB === 'undefined' || !indexedDB) return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(COVER_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(COVER_IDB_STORE)) {
          db.createObjectStore(COVER_IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

async function idbGetCover(id, isValid) {
  if (!id || !isValid()) return null;
  const db = await openCoverIdb();
  if (!db || !isValid()) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_IDB_STORE, 'readonly');
      const req = tx.objectStore(COVER_IDB_STORE).get(id);
      req.onsuccess = () => {
        if (!isValid()) {
          resolve(null);
          return;
        }
        const row = req.result;
        if (row && row.blob && Date.now() - (row.savedAt || 0) < COVER_IDB_TTL_MS) {
          resolve(row);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneCoverIdbIfNeeded(db, isValid) {
  if (!db || !isValid()) return;
  return new Promise((resolve) => {
    try {
      if (!isValid()) {
        resolve();
        return;
      }
      const tx = db.transaction(COVER_IDB_STORE, 'readwrite');
      const store = tx.objectStore(COVER_IDB_STORE);
      const countReq = store.count();
      countReq.onsuccess = () => {
        if (!isValid()) {
          try { tx.abort(); } catch {}
          resolve();
          return;
        }
        const total = countReq.result || 0;
        if (total <= COVER_IDB_MAX_ENTRIES) {
          resolve();
          return;
        }
        const allReq = store.getAll();
        allReq.onsuccess = () => {
          if (!isValid()) {
            try { tx.abort(); } catch {}
            resolve();
            return;
          }
          const rows = Array.isArray(allReq.result) ? allReq.result : [];
          rows.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
          const removeCount = Math.max(0, rows.length - Math.floor(COVER_IDB_MAX_ENTRIES * 0.85));
          for (let i = 0; i < removeCount; i++) {
            if (rows[i]?.id) store.delete(rows[i].id);
          }
          resolve();
        };
        allReq.onerror = () => resolve();
      };
      countReq.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbPutCover(id, blob, workingUrl, isValid) {
  if (!id || !blob || !isValid()) return false;
  const db = await openCoverIdb();
  if (!db || !isValid()) return false;
  const wrote = await new Promise((resolve) => {
    try {
      if (!isValid()) {
        resolve(false);
        return;
      }
      const tx = db.transaction(COVER_IDB_STORE, 'readwrite');
      tx.objectStore(COVER_IDB_STORE).put({
        id,
        blob,
        url: workingUrl || id,
        savedAt: Date.now(),
      });
      tx.oncomplete = () => resolve(Boolean(isValid()));
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (!wrote || !isValid()) return false;
  idbWriteCount++;
  if (idbWriteCount % 40 === 0 && isValid()) {
    scheduleIdle(() => {
      if (isValid()) pruneCoverIdbIfNeeded(db, isValid);
    }, 1000);
  }
  return true;
}

async function decodeBlobToDrawable(blob) {
  if (!blob) return null;
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      if (bmp && bmp.width > 0 && bmp.height > 0) return bmp;
    } catch {}
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return null;
  }
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve(null);
    };
    img.src = objUrl;
  });
}

async function fetchCoverBlobWithTimeout(url, timeoutMs = 4500, isValid = () => true, session = null) {
  if (typeof fetch !== 'function' || !isValid()) return null;
  const isThirdParty = isThirdPartyCoverUrl(url, session?.sameOrigin);
  if (isThirdParty && session && !session.canUseThirdParty()) return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const entry = ctrl ? { ctrl, isThirdParty } : null;
  if (entry) activeFetchEntries.add(entry);
  if (ctrl && session) session.registerFetch(ctrl);
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!isValid() || (isThirdParty && session && !session.canUseThirdParty()) || !res.ok) {
      return null;
    }
    const blob = await res.blob();
    if (
      !isValid() ||
      (isThirdParty && session && !session.canUseThirdParty()) ||
      !blob ||
      blob.size < 64
    ) {
      return null;
    }
    return blob;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (entry) activeFetchEntries.delete(entry);
    if (ctrl && session) session.unregisterFetch(ctrl);
  }
}

function loadCorsImageFallback(urls, timeoutMs = 5000, epochOrOpts = coverCacheEpoch) {
  const opts =
    typeof epochOrOpts === 'object' && epochOrOpts !== null
      ? epochOrOpts
      : { epoch: epochOrOpts };
  const epoch = typeof opts.epoch === 'number' ? opts.epoch : coverCacheEpoch;
  const session = opts.session || null;
  const isValid =
    typeof opts.isValid === 'function'
      ? opts.isValid
      : () => epoch === coverCacheEpoch && (!session || session.canProceed());
  const list = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
  if (!list.length || typeof Image === 'undefined' || !isValid()) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let idx = 0;
    let settled = false;
    let timer = null;
    let currentImg = null;
    let currentEntry = null;
    const cancel = () => {
      if (currentImg) {
        currentImg.onload = null;
        currentImg.onerror = null;
        try {
          currentImg.src = '';
        } catch {}
      }
      done(null);
    };
    const done = (res) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (currentEntry) activeImageEntries.delete(currentEntry);
      if (session) session.unregisterImage(cancel);
      resolve(res);
    };
    if (session) session.registerImage(cancel);
    const tryNext = () => {
      if (settled || !isValid()) return done(null);
      if (idx >= list.length) return done(null);
      const url = list[idx++];
      const isThirdParty = isThirdPartyCoverUrl(url, session?.sameOrigin);
      if (isThirdParty && session && !session.canUseThirdParty()) {
        return tryNext();
      }
      if (currentEntry) activeImageEntries.delete(currentEntry);
      currentEntry = { cancel, isThirdParty };
      activeImageEntries.add(currentEntry);
      if (timer) clearTimeout(timer);
      let img;
      try {
        img = new Image();
      } catch {
        return done(null);
      }
      currentImg = img;
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      timer = setTimeout(() => {
        img.onload = null;
        img.onerror = null;
        if (isValid()) failedUrlSet.add(url);
        tryNext();
      }, timeoutMs);
      img.onload = () => {
        if (!isValid() || (isThirdParty && session && !session.canUseThirdParty())) {
          return done(null);
        }
        if (img.naturalWidth > 0 && img.naturalHeight > 0) done(img);
        else tryNext();
      };
      img.onerror = () => {
        if (isValid()) failedUrlSet.add(url);
        tryNext();
      };
      img.src = url;
    };
    tryNext();
  });
}

async function loadCoverFast(urls, options = {}) {
  const session =
    options.session ||
    createCoverLoadSession({
      allowThirdParty: options.allowThirdParty !== false,
      sameOrigin: options.sameOrigin,
      isThirdPartyAllowed: options.isThirdPartyAllowed,
      isCancelled: options.isCancelled,
      isGlobalEpochValid: options.isGlobalEpochValid,
    });
  if (!session.canProceed()) return null;

  const rawList = session.filterUrls(urls);
  if (!rawList.length) return null;
  const epoch = session.epoch;
  const coverId = getCoverIdFromUrls(rawList);
  const idIsThirdParty = isThirdPartyCoverUrl(coverId, session.sameOrigin);
  const isEntryValid = () =>
    session.canProceed() && (!idIsThirdParty || session.canUseThirdParty());

  if (!isEntryValid()) return null;

  // 第 1 層：記憶體已解碼 ImageBitmap / Image（0ms 命中，轉主題/重畫海報即時完成）
  if (memoryCoverMap.has(coverId)) {
    return memoryCoverMap.get(coverId);
  }
  const inflightKey = `${epoch}|${session.canUseThirdParty() ? 'all' : 'fp'}|${coverId}`;
  if (inflightCoverMap.has(inflightKey)) {
    const shared = await inflightCoverMap.get(inflightKey);
    return isEntryValid() ? shared : null;
  }

  const task = (async () => {
    // 第 2 層：IndexedDB 持久化 Blob 圖庫（跨重新整理/重開瀏覽器 0 網絡請求）
    const cachedRow = await idbGetCover(coverId, isEntryValid);
    if (!isEntryValid()) return null;
    if (cachedRow && cachedRow.blob) {
      const decoded = await decodeBlobToDrawable(cachedRow.blob);
      if (!isEntryValid()) {
        if (decoded && typeof decoded.close === 'function') {
          try { decoded.close(); } catch {}
        }
        return null;
      }
      if (decoded) {
        memoryCoverMap.set(coverId, decoded);
        return decoded;
      }
    }

    // 第 3 層：優先嘗試本 session 未失敗過嘅封面鏡像源，拿到 Blob 寫入 IndexedDB
    const orderedUrls = rawList
      .filter((u) => !failedUrlSet.has(u))
      .concat(rawList.filter((u) => failedUrlSet.has(u)));

    for (const url of orderedUrls) {
      if (!session.canProceed()) return null;
      if (!session.isUrlAllowed(url)) continue;
      const urlIsThirdParty = isThirdPartyCoverUrl(url, session.sameOrigin);
      const isUrlValid = () =>
        session.canProceed() && (!urlIsThirdParty || session.canUseThirdParty());
      // 同源 /maimai-mobile/ 圖片唔走 credentials:'omit' CORS fetch，交由後面 Image 處理
      if (url.startsWith('/')) continue;
      const blob = await fetchCoverBlobWithTimeout(url, 4500, isUrlValid, session);
      if (!session.canProceed()) return null;
      if (urlIsThirdParty && !session.canUseThirdParty()) return null;
      if (blob) {
        const decoded = await decodeBlobToDrawable(blob);
        if (!isUrlValid()) {
          if (decoded && typeof decoded.close === 'function') {
            try { decoded.close(); } catch {}
          }
          return null;
        }
        if (decoded) {
          memoryCoverMap.set(coverId, decoded);
          await idbPutCover(coverId, blob, url, isUrlValid);
          return isUrlValid() ? decoded : null;
        }
      }
      if (isUrlValid()) failedUrlSet.add(url);
    }

    if (!session.canProceed()) return null;
    const allowedFallbackUrls = orderedUrls.filter((u) => session.isUrlAllowed(u));
    if (!allowedFallbackUrls.length) return null;
    // 後備：傳統 <img crossOrigin="anonymous">
    const fallbackImg = await loadCorsImageFallback(allowedFallbackUrls, 5000, {
      epoch,
      session,
      isValid: isEntryValid,
    });
    if (!isEntryValid()) return null;
    if (fallbackImg) {
      memoryCoverMap.set(coverId, fallbackImg);
    }
    return fallbackImg;
  })();

  inflightCoverMap.set(inflightKey, task);
  try {
    return await task;
  } finally {
    if (inflightCoverMap.get(inflightKey) === task) {
      inflightCoverMap.delete(inflightKey);
    }
  }
}

async function loadImagesPool(entries, concurrency = 12, onProgress = null, options = {}) {
  const session =
    options.session ||
    createCoverLoadSession({
      allowThirdParty: options.allowThirdParty !== false,
      sameOrigin: options.sameOrigin,
      isThirdPartyAllowed: options.isThirdPartyAllowed,
      isCancelled: options.isCancelled,
      isGlobalEpochValid: options.isGlobalEpochValid,
    });
  const result = new Map();
  const unique = [];
  const seenKeys = new Set();
  for (const e of entries || []) {
    if (!e || !e.key || seenKeys.has(e.key)) continue;
    seenKeys.add(e.key);
    const urls = session.filterUrls([e.coverUrls?.primary, e.coverUrls?.fallback, e.coverUrls?.fallback2]);
    if (!urls.length) {
      result.set(e.key, null);
      continue;
    }
    unique.push({ key: e.key, rawUrls: [e.coverUrls?.primary, e.coverUrls?.fallback, e.coverUrls?.fallback2].filter(Boolean) });
  }
  const total = unique.length;
  let doneCount = 0;
  if (onProgress) onProgress(0, total);
  if (!unique.length || !session.canProceed()) return result;
  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      if (!session.canProceed()) break;
      const cur = unique[cursor++];
      const liveUrls = session.filterUrls(cur.rawUrls);
      if (!liveUrls.length) {
        result.set(cur.key, null);
        doneCount++;
        if (onProgress && session.canProceed()) onProgress(doneCount, total);
        continue;
      }
      const img = await loadCoverFast(liveUrls, { session });
      if (!session.canProceed()) break;
      result.set(cur.key, img);
      doneCount++;
      if (onProgress && session.canProceed()) onProgress(doneCount, total);
    }
  };
  const workers = [];
  const count = Math.min(Math.max(1, concurrency), unique.length || 1);
  for (let i = 0; i < count; i++) workers.push(worker());
  await Promise.all(workers);
  return result;
}

// 當玩家打開 B50 總覽時，背景低優先序靜默預熱 B50 封面到 IndexedDB，撳「匯出 PNG」時秒出
function prewarmB50CoversIdle(ratingData, options = {}) {
  const session =
    options.session ||
    createCoverLoadSession({
      allowThirdParty: options.allowThirdParty !== false,
      sameOrigin: options.sameOrigin,
      isThirdPartyAllowed: options.isThirdPartyAllowed,
      isCancelled: options.isCancelled,
      isGlobalEpochValid: options.isGlobalEpochValid,
    });
  if (!session.canUseThirdParty()) {
    cancelCoverPrewarm();
    return;
  }
  if (prewarmRunning || !ratingData || !ratingData.newRecords || !session.canProceed()) return;
  const b50 = ratingData.newRecords
    .slice(0, ratingData.newTopCount)
    .concat(ratingData.oldRecords.slice(0, ratingData.oldTopCount));
  const pendingUrls = [];
  for (const r of b50) {
    const urls = session.filterUrls([r.coverUrls?.primary, r.coverUrls?.fallback, r.coverUrls?.fallback2]);
    if (urls.length && !memoryCoverMap.has(urls[0])) {
      pendingUrls.push(urls);
    }
  }
  if (!pendingUrls.length) return;
  prewarmSession = session;
  prewarmRunning = true;
  let idx = 0;
  const step = () => {
    prewarmIdleHandle = null;
    if (!prewarmRunning || !session.canProceed() || !session.canUseThirdParty()) {
      prewarmRunning = false;
      if (prewarmSession === session) prewarmSession = null;
      return;
    }
    if (idx >= pendingUrls.length) {
      prewarmRunning = false;
      if (prewarmSession === session) prewarmSession = null;
      return;
    }
    const batch = pendingUrls
      .slice(idx, idx + 2)
      .map((u) => session.filterUrls(u))
      .filter((u) => u.length > 0);
    idx += 2;
    Promise.all(batch.map((u) => loadCoverFast(u, { session })))
      .catch(() => {})
      .finally(() => {
        if (!prewarmRunning || !session.canProceed() || !session.canUseThirdParty()) {
          prewarmRunning = false;
          if (prewarmSession === session) prewarmSession = null;
          return;
        }
        prewarmIdleHandle = scheduleIdle(step, 800);
      });
  };
  prewarmIdleHandle = scheduleIdle(step, 800);
}

async function clearCoverCache({ skipIdbClear = false } = {}) {
  // 必須喺任何 await 之前同步遞增 epoch、取消預熱與中斷進行中請求，杜絕清快取後背景回寫
  coverCacheEpoch += 1;
  cancelCoverPrewarm();
  abortActiveCoverRequests();
  inflightCoverMap.clear();
  idbWriteCount = 0;

  memoryCoverMap.forEach((val) => {
    if (val && typeof val.close === 'function') {
      try {
        val.close();
      } catch {}
    }
  });
  memoryCoverMap.clear();
  failedUrlSet.clear();
  if (skipIdbClear) return true;
  const db = await openCoverIdb();
  if (!db) return true;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(COVER_IDB_STORE, 'readwrite');
      tx.objectStore(COVER_IDB_STORE).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

  // --- [Module: poster.mjs] ---
const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang HK", "Noto Sans TC", "Hiragino Sans", sans-serif';

// 字寬截斷 LRU 快取，避免重繪 50～200 張卡片時重複二分搜尋 measureText
const textTruncateCache = new Map();

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawRoundedCover(ctx, img, x, y, w, h, r, fallbackColor) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  const iw = img ? img.naturalWidth || img.width || 0 : 0;
  const ih = img ? img.naturalHeight || img.height || 0 : 0;
  if (img && iw > 0 && ih > 0) {
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = fallbackColor || '#1e293b';
    ctx.fillRect(x, y, w, h);
    if (w >= 48) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = `700 ${Math.round(Math.min(w, h) * 0.36)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('♪', x + w / 2, y + h / 2);
      ctx.textAlign = 'left';
    }
  }
  ctx.restore();
}

function truncateCanvasText(ctx, text, maxW) {
  const str = String(text || '');
  const cacheKey = `${ctx.font}|${maxW}|${str}`;
  const hit = textTruncateCache.get(cacheKey);
  if (hit !== undefined) return hit;

  let out = str;
  if (ctx.measureText(str).width > maxW) {
    let lo = 0;
    let hi = str.length;
    const ell = '…';
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(str.slice(0, mid) + ell).width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    out = str.slice(0, lo) + ell;
  }
  if (textTruncateCache.size > 1500) textTruncateCache.clear();
  textTruncateCache.set(cacheKey, out);
  return out;
}

function getPosterPalette(theme) {
  if (theme === 'dark') {
    return {
      isDark: true,
      bgTop: '#0b1120',
      bgMid: '#0f172a',
      bgBot: '#1e1b4b',
      orbA: 'rgba(56, 189, 248, 0.22)',
      orbB: 'rgba(244, 114, 182, 0.18)',
      orbC: 'rgba(129, 140, 248, 0.20)',
      panelBg: 'rgba(15, 23, 42, 0.78)',
      panelBorder: 'rgba(148, 163, 184, 0.24)',
      cardBg: 'rgba(30, 41, 59, 0.86)',
      cardBorder: 'rgba(148, 163, 184, 0.22)',
      pillBg: 'rgba(15, 23, 42, 0.82)',
      ink: '#f8fafc',
      inkSub: '#cbd5e1',
      inkMuted: '#94a3b8',
      accentA: '#38bdf8',
      accentB: '#f472b6',
      accentC: '#a78bfa',
      trackBg: 'rgba(51, 65, 85, 0.6)',
      gridLine: 'rgba(148, 163, 184, 0.22)',
      tilePh: '#1e293b',
    };
  }
  return {
    isDark: false,
    bgTop: '#e0f2fe',
    bgMid: '#f3e8ff',
    bgBot: '#fce7f3',
    orbA: 'rgba(56, 189, 248, 0.28)',
    orbB: 'rgba(244, 114, 182, 0.24)',
    orbC: 'rgba(167, 139, 250, 0.24)',
    panelBg: 'rgba(255, 255, 255, 0.78)',
    panelBorder: 'rgba(148, 163, 184, 0.35)',
    cardBg: 'rgba(255, 255, 255, 0.92)',
    cardBorder: 'rgba(100, 116, 139, 0.20)',
    pillBg: 'rgba(255, 255, 255, 0.86)',
    ink: '#0f172a',
    inkSub: '#334155',
    inkMuted: '#64748b',
    accentA: '#0284c7',
    accentB: '#db2777',
    accentC: '#6366f1',
    trackBg: 'rgba(148, 163, 184, 0.25)',
    gridLine: 'rgba(100, 116, 139, 0.25)',
    tilePh: '#cbd5e1',
  };
}

function paintPosterBackground(ctx, W, H, pal) {
  const bg = ctx.createLinearGradient(0, 0, W * 0.4, H);
  bg.addColorStop(0, pal.bgTop);
  bg.addColorStop(0.5, pal.bgMid);
  bg.addColorStop(1, pal.bgBot);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const drawOrb = (cx, cy, rad, color) => {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  drawOrb(W * 0.14, H * 0.08, Math.min(W, H) * 0.52, pal.orbA);
  drawOrb(W * 0.88, H * 0.22, Math.min(W, H) * 0.48, pal.orbB);
  drawOrb(W * 0.5, H * 0.92, Math.min(W, H) * 0.55, pal.orbC);
}

function getBoardRankClass(it) {
  if (!it.played || it.achievement <= 0) return 'unplayed';
  if (it.achievement >= 100.5) return 'rank-sssp';
  if (it.achievement >= 100.0) return 'rank-sss';
  if (it.achievement >= 99.0) return 'rank-ss';
  if (it.achievement >= 97.0) return 'rank-s';
  return 'rank-low';
}

function getCanvasTileOverlay(it) {
  if (!it.played || it.achievement <= 0) {
    return { bg: 'rgba(15, 23, 42, 0.72)', fg: '#94a3b8', label: '' };
  }
  if (it.achievement >= 100.5) {
    return {
      gradient: ['rgba(244, 114, 182, 0.34)', 'rgba(56, 189, 248, 0.34)', 'rgba(250, 204, 21, 0.38)'],
      fg: '#fef9c3',
      label: 'SSS+',
    };
  }
  if (it.achievement >= 100.0) {
    return { bg: 'rgba(14, 165, 233, 0.32)', fg: '#e0f2fe', label: 'SSS' };
  }
  if (it.achievement >= 99.5) {
    return { bg: 'rgba(249, 115, 22, 0.30)', fg: '#ffedd5', label: 'SS+' };
  }
  if (it.achievement >= 99.0) {
    return { bg: 'rgba(245, 158, 11, 0.28)', fg: '#fef3c7', label: 'SS' };
  }
  if (it.achievement >= 98.0) {
    return { bg: 'rgba(234, 179, 8, 0.24)', fg: '#fef08a', label: 'S+' };
  }
  if (it.achievement >= 97.0) {
    return { bg: 'rgba(234, 179, 8, 0.20)', fg: '#fef9c3', label: 'S' };
  }
  return { bg: 'rgba(15, 23, 42, 0.56)', fg: '#cbd5e1', label: it.rankTitle || '' };
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 轉換失敗（Canvas 回傳空檔案）'));
      }, 'image/png');
      return;
    }
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const parts = dataUrl.split(',');
      const bin = atob(parts[1] || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve(new Blob([bytes], { type: 'image/png' }));
    } catch (e) {
      reject(e);
    }
  });
}

async function generateLevelBoardCanvas(
  boardData,
  profile,
  region,
  gameVer,
  theme,
  activeSource,
  onProgress,
  options = {}
) {
  const { allowThirdPartyCovers = true, sameOrigin, coverSession = null } = options;
  const pal = getPosterPalette(theme);
  const groups = boardData.groups || [];
  const st = boardData.stats || { all: 0 };

  const maxSafePixels = 14500000;
  const W = 1400;
  const padX = 36;
  const lblW = 86;
  const rowPad = 14;
  const gap = 8;
  const headerH = 264;
  const footerH = 62;
  const innerW = W - padX * 2 - lblW - rowPad * 2;
  let cols = 12;
  let tileSize = Math.floor((innerW - gap * (cols - 1)) / cols);
  const computeH = (c, ts) => {
    let sum = headerH + footerH;
    for (const g of groups) {
      const rows = Math.max(1, Math.ceil((g.items?.length || 0) / c));
      sum += rows * ts + Math.max(0, rows - 1) * gap + rowPad * 2 + 12;
    }
    return Math.max(sum, headerH + footerH + 140);
  };
  let H = computeH(cols, tileSize);
  while (W * H > maxSafePixels && cols < 24) {
    cols += 2;
    tileSize = Math.floor((innerW - gap * (cols - 1)) / cols);
    H = computeH(cols, tileSize);
  }

  const entries = [];
  groups.forEach((g) => {
    (g.items || []).forEach((it) => entries.push({ key: it.key, coverUrls: it.coverUrls }));
  });
  const imgMap = await loadImagesPool(entries, 12, onProgress, {
    allowThirdParty: allowThirdPartyCovers,
    sameOrigin,
    session: coverSession,
  });
  if (coverSession && !coverSession.canProceed()) return null;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('瀏覽器唔支援 Canvas 2D');
  ctx.textBaseline = 'middle';

  paintPosterBackground(ctx, W, H, pal);

  roundRectPath(ctx, padX, 24, W - padX * 2, 120, 22);
  ctx.fillStyle = pal.panelBg;
  ctx.fill();
  ctx.strokeStyle = pal.panelBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = pal.accentA;
  ctx.font = `900 16px ${FONT_STACK}`;
  ctx.fillText('LEVEL COMPLETION TABLE · 定數完成表', padX + 26, 56);

  ctx.fillStyle = pal.ink;
  ctx.font = `900 48px ${FONT_STACK}`;
  ctx.fillText(`LEVEL ${boardData.bucket}`, padX + 26, 102);

  const playerName = profile?.playerName || 'Player';
  const verLabel = getVersionName(gameVer);
  const regionLabel = region === 'jp' ? 'JP 日本版' : 'INTL 國際版';
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.ink;
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText(truncateCanvasText(ctx, playerName, 440), W - padX - 26, 62);
  ctx.fillStyle = pal.inkSub;
  ctx.font = `600 15px ${FONT_STACK}`;
  ctx.fillText(`${regionLabel} · ${verLabel} · 總數 ${st.all} 譜面`, W - padX - 26, 94);
  ctx.fillStyle = pal.inkMuted;
  ctx.font = `600 14px ${FONT_STACK}`;
  ctx.fillText(new Date().toISOString().slice(0, 10), W - padX - 26, 118);
  ctx.textAlign = 'left';

  const drawPillRow = (pills, y) => {
    const gapP = 8;
    const pw = (W - padX * 2 - gapP * (pills.length - 1)) / pills.length;
    pills.forEach((p, i) => {
      const px = padX + i * (pw + gapP);
      roundRectPath(ctx, px, y, pw, 44, 10);
      ctx.fillStyle = pal.pillBg;
      ctx.fill();
      ctx.strokeStyle = p.color || pal.panelBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = p.color || pal.inkMuted;
      ctx.font = `800 12px ${FONT_STACK}`;
      ctx.fillText(p.label, px + pw / 2, y + 14);
      ctx.fillStyle = pal.ink;
      ctx.font = `900 17px ${FONT_STACK}`;
      ctx.fillText(`${p.val}`, px + pw / 2, y + 32);
    });
    ctx.textAlign = 'left';
  };

  drawPillRow(
    [
      { label: 'CLEAR / ALL', val: `${st.clear || 0}/${st.all || 0}`, color: pal.accentA },
      { label: 'S', val: st.s || 0, color: '#d97706' },
      { label: 'S+', val: st.sp || 0, color: '#f59e0b' },
      { label: 'SS', val: st.ss || 0, color: '#ea580c' },
      { label: 'SS+', val: st.ssp || 0, color: '#f97316' },
      { label: 'SSS', val: st.sss || 0, color: '#0284c7' },
      { label: 'SSS+', val: st.sssp || 0, color: '#ec4899' },
    ],
    154
  );

  drawPillRow(
    [
      { label: 'SYNC', val: st.sync || 0, color: '#6366f1' },
      { label: 'FC', val: st.fc || 0, color: '#10b981' },
      { label: 'FC+', val: st.fcp || 0, color: '#059669' },
      { label: 'AP', val: st.ap || 0, color: '#ca8a04' },
      { label: 'AP+', val: st.app || 0, color: '#a16207' },
      { label: 'FS', val: st.fs || 0, color: '#0284c7' },
      { label: 'FS+', val: st.fsp || 0, color: '#0369a1' },
      { label: 'FDX', val: st.fdx || 0, color: '#d97706' },
      { label: 'FDX+', val: st.fdxp || 0, color: '#db2777' },
    ],
    204
  );

  const barX = padX;
  const barY = 254;
  const barW = W - padX * 2;
  const barH = 10;
  roundRectPath(ctx, barX, barY, barW, barH, 5);
  ctx.fillStyle = pal.trackBg;
  ctx.fill();
  if (st.all > 0) {
    ctx.save();
    roundRectPath(ctx, barX, barY, barW, barH, 5);
    ctx.clip();
    const segs = [
      { val: st.sssp || 0, color: '#ec4899' },
      { val: Math.max(0, (st.sss || 0) - (st.sssp || 0)), color: '#38bdf8' },
      { val: Math.max(0, (st.ssp || 0) - (st.sss || 0)), color: '#fb923c' },
      { val: Math.max(0, (st.ss || 0) - (st.ssp || 0)), color: '#f59e0b' },
      { val: Math.max(0, (st.s || 0) - (st.ss || 0)), color: '#facc15' },
      { val: Math.max(0, (st.clear || 0) - (st.s || 0)), color: '#64748b' },
    ];
    let curX = barX;
    segs.forEach((seg) => {
      if (seg.val <= 0) return;
      const sw = (seg.val / st.all) * barW;
      ctx.fillStyle = seg.color;
      ctx.fillRect(curX, barY, sw + 0.5, barH);
      curX += sw;
    });
    ctx.restore();
  }

  let curY = headerH + 8;
  if (!groups.length) {
    roundRectPath(ctx, padX, curY, W - padX * 2, 100, 16);
    ctx.fillStyle = pal.panelBg;
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `700 20px ${FONT_STACK}`;
    ctx.fillText('暫無此等級嘅定數譜面資料', W / 2, curY + 50);
    ctx.textAlign = 'left';
  } else {
    for (const g of groups) {
      const list = g.items || [];
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const groupH = rows * tileSize + Math.max(0, rows - 1) * gap + rowPad * 2;
      roundRectPath(ctx, padX, curY, W - padX * 2, groupH, 16);
      ctx.fillStyle = pal.panelBg;
      ctx.fill();
      ctx.strokeStyle = pal.panelBorder;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const lblCx = padX + lblW / 2;
      const lblCy = curY + groupH / 2;
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.accentA;
      ctx.font = `900 32px ${FONT_STACK}`;
      ctx.fillText(g.subLabel, lblCx, lblCy - 10);
      ctx.fillStyle = pal.inkMuted;
      ctx.font = `700 13px ${FONT_STACK}`;
      const gDone = list.filter((x) => x.achievement >= 100.0).length;
      ctx.fillText(`${gDone}/${list.length}`, lblCx, lblCy + 18);
      ctx.textAlign = 'left';

      ctx.strokeStyle = pal.gridLine;
      ctx.beginPath();
      ctx.moveTo(padX + lblW, curY + 14);
      ctx.lineTo(padX + lblW, curY + groupH - 14);
      ctx.stroke();

      const startX = padX + lblW + rowPad;
      const startY = curY + rowPad;
      list.forEach((it, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const tx = startX + c * (tileSize + gap);
        const ty = startY + r * (tileSize + gap);
        const img = imgMap.get(it.key);
        const diffCol = DIFF_COLORS[it.difficulty] || '#a855f7';

        drawRoundedCover(ctx, img, tx, ty, tileSize, tileSize, 9, pal.tilePh);

        const ov = getCanvasTileOverlay(it);
        ctx.save();
        roundRectPath(ctx, tx, ty, tileSize, tileSize, 9);
        ctx.clip();
        if (ov.gradient) {
          const og = ctx.createLinearGradient(tx, ty, tx + tileSize, ty + tileSize);
          og.addColorStop(0, ov.gradient[0]);
          og.addColorStop(0.5, ov.gradient[1]);
          og.addColorStop(1, ov.gradient[2]);
          ctx.fillStyle = og;
        } else {
          ctx.fillStyle = ov.bg;
        }
        ctx.fillRect(tx, ty, tileSize, tileSize);

        if (!img) {
          ctx.fillStyle = it.played ? 'rgba(255,255,255,0.75)' : 'rgba(203,213,225,0.7)';
          ctx.font = `700 ${Math.max(9, Math.round(tileSize * 0.11))}px ${FONT_STACK}`;
          ctx.textAlign = 'center';
          ctx.fillText(truncateCanvasText(ctx, it.songName, tileSize - 8), tx + tileSize / 2, ty + tileSize - 12);
        }

        if (ov.label) {
          const fs = Math.max(12, Math.round(tileSize * (ov.label.length >= 4 ? 0.22 : 0.26)));
          ctx.font = `900 ${fs}px ${FONT_STACK}`;
          ctx.textAlign = 'center';
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
          ctx.strokeText(ov.label, tx + tileSize / 2, ty + tileSize / 2);
          ctx.fillStyle = ov.fg;
          ctx.fillText(ov.label, tx + tileSize / 2, ty + tileSize / 2);
        }
        ctx.restore();

        roundRectPath(ctx, tx + 1, ty + 1, tileSize - 2, tileSize - 2, 9);
        ctx.strokeStyle = diffCol;
        ctx.lineWidth = it.achievement >= 100.5 ? 3 : 2;
        ctx.stroke();

        const ctTxt = it.chartType === ChartType.DX ? 'DX' : 'STD';
        const bw = ctTxt === 'DX' ? 22 : 27;
        roundRectPath(ctx, tx + tileSize - bw - 3, ty + 3, bw, 14, 4);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
        ctx.fill();
        ctx.fillStyle = it.chartType === ChartType.DX ? '#fdba74' : '#7dd3fc';
        ctx.font = `900 9.5px ${FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText(ctTxt, tx + tileSize - bw / 2 - 3, ty + 10);

        const fBadge = it.fcap || (it.sync && ['FS', 'FS+', 'FSD', 'FSD+'].includes(it.sync) ? it.sync : '');
        if (fBadge) {
          const fw = Math.max(22, fBadge.length * 7 + 8);
          roundRectPath(ctx, tx + tileSize - fw - 3, ty + tileSize - 17, fw, 14, 4);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
          ctx.fill();
          ctx.fillStyle = fBadge.includes('AP') ? '#fde047' : fBadge.includes('FSD') ? '#fb923c' : '#6ee7b7';
          ctx.font = `900 9.5px ${FONT_STACK}`;
          ctx.fillText(fBadge, tx + tileSize - fw / 2 - 3, ty + tileSize - 10);
        }
        ctx.textAlign = 'left';
      });

      curY += groupH + 12;
    }
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = pal.inkMuted;
  ctx.font = `600 13px ${FONT_STACK}`;
  ctx.fillText(
    `maimai B50 Private Userscript · 定數來源：${SOURCE_LABELS[activeSource] || 'Local DB'} · 僅供個人瀏覽與分享（不含官方角色素材）`,
    W / 2,
    H - 26
  );
  ctx.textAlign = 'left';
  return canvas;
}

async function generateB50PosterCanvas(
  d,
  profile,
  region,
  gameVer,
  theme,
  options = {},
  onProgress = null
) {
  const {
    activeSource = null,
    dxrMeta = null,
    getPlayCountFn = null,
    allowThirdPartyCovers = true,
    sameOrigin,
    coverSession = null,
  } = options;
  const pal = getPosterPalette(theme);
  const b35 = (d.oldRecords || []).slice(0, d.oldTopCount);
  const b15 = (d.newRecords || []).slice(0, d.newTopCount);
  const allB50 = b35.concat(b15);

  const W = 1520;
  const padX = 36;
  const cols = 5;
  const gap = 12;
  const cardW = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols);
  const cardH = 104;
  const rows35 = Math.max(1, Math.ceil(b35.length / cols));
  const rows15 = Math.max(1, Math.ceil(b15.length / cols));
  const headerH = 166;
  const secHeadH = 44;
  const secGap = 24;
  const analysisH = 340;
  const footerH = 54;
  const H =
    headerH +
    secHeadH +
    rows35 * cardH +
    Math.max(0, rows35 - 1) * gap +
    secGap +
    secHeadH +
    rows15 * cardH +
    Math.max(0, rows15 - 1) * gap +
    secGap +
    secHeadH +
    analysisH +
    footerH;

  const entries = allB50.map((r) => ({
    key: getRecordKey(r),
    coverUrls: r.coverUrls,
  }));
  const imgMap = await loadImagesPool(entries, 12, onProgress, {
    allowThirdParty: allowThirdPartyCovers,
    sameOrigin,
    session: coverSession,
  });
  if (coverSession && !coverSession.canProceed()) return null;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('瀏覽器唔支援 Canvas 2D');
  ctx.textBaseline = 'middle';

  paintPosterBackground(ctx, W, H, pal);

  roundRectPath(ctx, padX, 24, W - padX * 2, 128, 24);
  ctx.fillStyle = pal.panelBg;
  ctx.fill();
  ctx.strokeStyle = pal.panelBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, padX, 24, W - padX * 2, 128, 24);
  ctx.clip();
  const strip = ctx.createLinearGradient(padX, 24, W - padX, 24);
  strip.addColorStop(0, '#38bdf8');
  strip.addColorStop(0.5, '#a855f7');
  strip.addColorStop(1, '#f472b6');
  ctx.fillStyle = strip;
  ctx.fillRect(padX, 24, W - padX * 2, 7);
  ctx.restore();

  const playerName = profile?.playerName || 'Player';
  const official = typeof profile?.officialRating === 'number' ? profile.officialRating : null;
  const diffStr = official !== null ? `${d.total - official >= 0 ? '+' : ''}${d.total - official}` : '-';
  const avg35 = b35.length ? (d.oldSum / b35.length).toFixed(1) : '-';
  const avg15 = b15.length ? (d.newSum / b15.length).toFixed(1) : '-';

  ctx.fillStyle = pal.accentA;
  ctx.font = `900 14px ${FONT_STACK}`;
  ctx.fillText(`MAIMAI DX BEST 50 · ${region === 'jp' ? 'JP 日本版' : 'INTL 國際版'} · ${getVersionName(gameVer)}`, padX + 28, 56);

  ctx.fillStyle = pal.ink;
  ctx.font = `900 34px ${FONT_STACK}`;
  ctx.fillText(truncateCanvasText(ctx, playerName, 540), padX + 28, 96);

  ctx.fillStyle = pal.inkMuted;
  ctx.font = `600 14px ${FONT_STACK}`;
  ctx.fillText(
    `公式 Rating：${official !== null ? official : 'N/A'}（差值 ${diffStr}） · ${new Date().toISOString().slice(0, 10)}`,
    padX + 28,
    128
  );

  const rBoxW = 470;
  const rBoxX = W - padX - rBoxW - 22;
  roundRectPath(ctx, rBoxX, 42, rBoxW, 92, 18);
  const rg = ctx.createLinearGradient(rBoxX, 42, rBoxX + rBoxW, 134);
  rg.addColorStop(0, pal.isDark ? 'rgba(56,189,248,0.22)' : 'rgba(14,165,233,0.14)');
  rg.addColorStop(1, pal.isDark ? 'rgba(244,114,182,0.22)' : 'rgba(236,72,153,0.14)');
  ctx.fillStyle = rg;
  ctx.fill();
  ctx.strokeStyle = pal.panelBorder;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = pal.inkMuted;
  ctx.font = `800 13px ${FONT_STACK}`;
  ctx.fillText('TOTAL RATING', rBoxX + 22, 64);
  ctx.fillStyle = pal.ink;
  ctx.font = `900 46px ${FONT_STACK}`;
  ctx.fillText(String(d.total), rBoxX + 22, 104);

  ctx.textAlign = 'right';
  ctx.fillStyle = pal.accentA;
  ctx.font = `800 17px ${FONT_STACK}`;
  ctx.fillText(`B35  ${d.oldSum}  (均 ${avg35} / 底 ${d.oldFloor})`, rBoxX + rBoxW - 20, 72);
  ctx.fillStyle = pal.accentB;
  ctx.fillText(`B15  ${d.newSum}  (均 ${avg15} / 底 ${d.newFloor})`, rBoxX + rBoxW - 20, 104);
  ctx.textAlign = 'left';

  const drawSectionHead = (title, sub, y, accentColor) => {
    roundRectPath(ctx, padX, y + 6, 8, 26, 4);
    ctx.fillStyle = accentColor;
    ctx.fill();
    ctx.fillStyle = pal.ink;
    ctx.font = `900 22px ${FONT_STACK}`;
    ctx.fillText(title, padX + 18, y + 19);
    ctx.textAlign = 'right';
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `700 14px ${FONT_STACK}`;
    ctx.fillText(sub, W - padX, y + 19);
    ctx.textAlign = 'left';
  };

  const drawSongGrid = (list, startY) => {
    if (!list.length) {
      roundRectPath(ctx, padX, startY, W - padX * 2, cardH, 14);
      ctx.fillStyle = pal.panelBg;
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.inkMuted;
      ctx.font = `700 18px ${FONT_STACK}`;
      ctx.fillText('暫無紀錄', W / 2, startY + cardH / 2);
      ctx.textAlign = 'left';
      return;
    }
    list.forEach((r, idx) => {
      const row = Math.floor(idx / cols);
      const col = idx % cols;
      const x = padX + col * (cardW + gap);
      const y = startY + row * (cardH + gap);
      const diffCol = DIFF_COLORS[r.difficulty] || '#a855f7';
      const k = getRecordKey(r);
      const img = imgMap.get(k);

      roundRectPath(ctx, x, y, cardW, cardH, 14);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.save();
      roundRectPath(ctx, x, y, cardW, cardH, 14);
      ctx.clip();
      ctx.fillStyle = diffCol;
      ctx.fillRect(x, y, 5, cardH);
      ctx.restore();

      drawRoundedCover(ctx, img, x + 11, y + 11, 82, 82, 9, pal.tilePh);

      const rx = x + 102;
      const rw = cardW - 112;

      ctx.fillStyle = pal.inkMuted;
      ctx.font = `900 12px ${FONT_STACK}`;
      ctx.fillText(`#${idx + 1}`, rx, y + 20);

      let bx = rx + (idx + 1 >= 10 ? 30 : 23);
      const drawMiniBadge = (txt, bg, fg) => {
        ctx.font = `900 10px ${FONT_STACK}`;
        const tw = ctx.measureText(txt).width + 10;
        roundRectPath(ctx, bx, y + 11, tw, 17, 4);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.fillStyle = fg;
        ctx.textAlign = 'center';
        ctx.fillText(txt, bx + tw / 2, y + 19.5);
        ctx.textAlign = 'left';
        bx += tw + 4;
      };
      drawMiniBadge(
        r.chartType === ChartType.DX ? 'DX' : 'STD',
        r.chartType === ChartType.DX ? '#ea580c' : '#0284c7',
        '#ffffff'
      );
      drawMiniBadge(DIFF_SHORT[r.difficulty], diffCol, '#ffffff');
      drawMiniBadge(
        `${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}`,
        pal.isDark ? '#334155' : '#e2e8f0',
        pal.ink
      );

      const pcEntry = getPlayCountFn ? getPlayCountFn(r) : null;
      if (pcEntry) {
        ctx.textAlign = 'right';
        ctx.fillStyle = pal.accentA;
        ctx.font = `800 10.5px ${FONT_STACK}`;
        ctx.fillText(`${pcEntry[0]}次`, x + cardW - 10, y + 20);
        ctx.textAlign = 'left';
      }

      ctx.fillStyle = pal.ink;
      ctx.font = `800 14.5px ${FONT_STACK}`;
      ctx.fillText(truncateCanvasText(ctx, r.songName, rw), rx, y + 48);

      ctx.fillStyle = pal.inkSub;
      ctx.font = `800 12.5px ${FONT_STACK}`;
      ctx.fillText(`${r.achievement.toFixed(4)}%`, rx, y + 73);

      const rkCol =
        r.achievement >= 100.5
          ? '#ec4899'
          : r.achievement >= 100.0
            ? '#0284c7'
            : r.achievement >= 99.0
              ? '#ea580c'
              : pal.inkSub;
      ctx.fillStyle = rkCol;
      ctx.font = `900 11.5px ${FONT_STACK}`;
      const fcTxt = [r.rankTitle, r.fcap, r.sync && ['FS', 'FS+', 'FSD', 'FSD+'].includes(r.sync) ? r.sync : '']
        .filter(Boolean)
        .join(' · ');
      ctx.fillText(truncateCanvasText(ctx, fcTxt, rw - 54), rx, y + 91);

      ctx.textAlign = 'right';
      ctx.fillStyle = pal.accentA;
      ctx.font = `900 22px ${FONT_STACK}`;
      ctx.fillText(String(r.intRating), x + cardW - 10, y + 78);
      if (r.apBonus) {
        ctx.fillStyle = '#eab308';
        ctx.font = `900 10px ${FONT_STACK}`;
        ctx.fillText('+1 AP', x + cardW - 10, y + 94);
      }
      ctx.textAlign = 'left';
    });
  };

  let curY = headerH;
  drawSectionHead(
    '01. BEST 35（舊曲）',
    `合計 ${d.oldSum} · 平均 ${avg35} · 門檻 ${d.oldFloor}`,
    curY,
    pal.accentA
  );
  curY += secHeadH;
  drawSongGrid(b35, curY);
  curY += rows35 * cardH + Math.max(0, rows35 - 1) * gap + secGap;

  drawSectionHead(
    '02. BEST 15（新曲）',
    `合計 ${d.newSum} · 平均 ${avg15} · 門檻 ${d.newFloor}`,
    curY,
    pal.accentB
  );
  curY += secHeadH;
  drawSongGrid(b15, curY);
  curY += rows15 * cardH + Math.max(0, rows15 - 1) * gap + secGap;

  drawSectionHead('03. ANALYSIS（B50 組成分析）', 'Rating 分布 · 達成結構 · 配置雷達', curY, pal.accentC);
  curY += secHeadH;

  const panelGap = 16;
  const p1W = 480;
  const p2W = 540;
  const p3W = W - padX * 2 - p1W - p2W - panelGap * 2;
  const drawAnalysisPanel = (px, pw, title) => {
    roundRectPath(ctx, px, curY, pw, analysisH, 18);
    ctx.fillStyle = pal.panelBg;
    ctx.fill();
    ctx.strokeStyle = pal.panelBorder;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = pal.ink;
    ctx.font = `900 16px ${FONT_STACK}`;
    ctx.fillText(title, px + 20, curY + 28);
  };

  const p1X = padX;
  drawAnalysisPanel(p1X, p1W, 'Rating 分布（B35 藍 / B15 粉）');
  const cX = p1X + 46;
  const cY = curY + 56;
  const cW = p1W - 66;
  const cH = analysisH - 102;
  const rts = allB50.map((r) => r.intRating);
  const minRt = rts.length ? Math.floor(Math.min(...rts) / 10) * 10 : 0;
  const maxRt = rts.length ? Math.ceil((Math.max(...rts) + 1) / 10) * 10 : 100;
  const span = Math.max(10, maxRt - minRt);
  ctx.strokeStyle = pal.gridLine;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = cY + (cH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(cX, gy);
    ctx.lineTo(cX + cW, gy);
    ctx.stroke();
    const val = Math.round(maxRt - (span * i) / 4);
    ctx.textAlign = 'right';
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.fillText(String(val), cX - 8, gy);
  }
  ctx.textAlign = 'left';
  if (allB50.length) {
    const barAreaW = cW / 2 - 6;
    const drawSeries = (arr, startX, color, lbl) => {
      if (!arr.length) return;
      const bw = Math.max(2, barAreaW / arr.length - 1);
      arr.forEach((r, i) => {
        const norm = Math.max(0.05, Math.min(1, (r.intRating - minRt) / span));
        const bh = norm * cH;
        ctx.fillStyle = color;
        ctx.fillRect(startX + i * (barAreaW / arr.length), cY + cH - bh, bw, bh);
      });
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.inkMuted;
      ctx.font = `800 11.5px ${FONT_STACK}`;
      ctx.fillText(lbl, startX + barAreaW / 2, cY + cH + 20);
      ctx.textAlign = 'left';
    };
    drawSeries(b35, cX, pal.accentA, `B35 (${b35.length} 首)`);
    drawSeries(b15, cX + cW / 2 + 6, pal.accentB, `B15 (${b15.length} 首)`);
  }

  const p2X = p1X + p1W + panelGap;
  drawAnalysisPanel(p2X, p2W, '評價 / 連擊 / 同步 / DX 星分布');
  const drawStackedRow = (label, segments, ry) => {
    const total = segments.reduce((s, x) => s + x.count, 0);
    ctx.fillStyle = pal.inkSub;
    ctx.font = `800 13px ${FONT_STACK}`;
    ctx.fillText(label, p2X + 20, ry + 10);
    ctx.textAlign = 'right';
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `700 12px ${FONT_STACK}`;
    ctx.fillText(`${total} 首`, p2X + p2W - 20, ry + 10);
    ctx.textAlign = 'left';

    const bx = p2X + 20;
    const bw = p2W - 40;
    const bh = 22;
    roundRectPath(ctx, bx, ry + 22, bw, bh, 7);
    ctx.fillStyle = pal.trackBg;
    ctx.fill();
    if (total > 0) {
      ctx.save();
      roundRectPath(ctx, bx, ry + 22, bw, bh, 7);
      ctx.clip();
      let sx = bx;
      segments.forEach((seg) => {
        if (seg.count <= 0) return;
        const sw = (seg.count / total) * bw;
        ctx.fillStyle = seg.color;
        ctx.fillRect(sx, ry + 22, sw + 0.5, bh);
        if (sw >= 26) {
          ctx.textAlign = 'center';
          ctx.fillStyle = '#0f172a';
          ctx.font = `900 10.5px ${FONT_STACK}`;
          ctx.fillText(String(seg.count), sx + sw / 2, ry + 33);
        }
        sx += sw;
      });
      ctx.restore();
      ctx.textAlign = 'left';
    }
    let lx = bx;
    segments.forEach((seg) => {
      if (seg.count <= 0) return;
      const txt = `${seg.label} ${seg.count}`;
      ctx.font = `700 11px ${FONT_STACK}`;
      const tw = ctx.measureText(txt).width + 18;
      if (lx + tw > p2X + p2W - 18) return;
      ctx.fillStyle = seg.color;
      ctx.beginPath();
      ctx.arc(lx + 4, ry + 54, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.inkMuted;
      ctx.fillText(txt, lx + 12, ry + 54);
      lx += tw;
    });
  };

  const countBy = (fn) => {
    const m = new Map();
    allB50.forEach((r) => {
      const k = fn(r);
      m.set(k, (m.get(k) || 0) + 1);
    });
    return m;
  };
  const rkM = countBy((r) =>
    r.achievement >= 100.5
      ? 'SSS+'
      : r.achievement >= 100
        ? 'SSS'
        : r.achievement >= 99.5
          ? 'SS+'
          : r.achievement >= 99
            ? 'SS'
            : r.achievement >= 97
              ? 'S/S+'
              : '他'
  );
  drawStackedRow(
    'Rank 評價',
    [
      { label: 'SSS+', count: rkM.get('SSS+') || 0, color: '#f472b6' },
      { label: 'SSS', count: rkM.get('SSS') || 0, color: '#38bdf8' },
      { label: 'SS+', count: rkM.get('SS+') || 0, color: '#fb923c' },
      { label: 'SS', count: rkM.get('SS') || 0, color: '#fbbf24' },
      { label: 'S/S+', count: rkM.get('S/S+') || 0, color: '#fde047' },
      { label: '其他', count: rkM.get('他') || 0, color: '#94a3b8' },
    ],
    curY + 54
  );

  const fcM = countBy((r) => r.fcap || '無');
  drawStackedRow(
    'Combo 連擊',
    [
      { label: 'AP+', count: fcM.get('AP+') || 0, color: '#fde047' },
      { label: 'AP', count: fcM.get('AP') || 0, color: '#facc15' },
      { label: 'FC+', count: fcM.get('FC+') || 0, color: '#34d399' },
      { label: 'FC', count: fcM.get('FC') || 0, color: '#6ee7b7' },
      { label: '無', count: fcM.get('無') || 0, color: '#94a3b8' },
    ],
    curY + 124
  );

  const syM = countBy((r) => r.sync || '無');
  drawStackedRow(
    'Sync 同步',
    [
      { label: 'FSD+', count: syM.get('FSD+') || 0, color: '#f472b6' },
      { label: 'FSD', count: syM.get('FSD') || 0, color: '#fb923c' },
      { label: 'FS+', count: syM.get('FS+') || 0, color: '#38bdf8' },
      { label: 'FS', count: syM.get('FS') || 0, color: '#7dd3fc' },
      { label: 'SYNC', count: syM.get('SYNC') || 0, color: '#a78bfa' },
      { label: '無', count: syM.get('無') || 0, color: '#94a3b8' },
    ],
    curY + 194
  );

  const dxStats = computeDxStarStats(allB50);
  if (dxStats.totalWithDx > 0) {
    drawStackedRow(
      'DX 星星',
      DX_STAR_DEFS.filter((def) => def.stars >= 1)
        .map((def) => ({
          label: `✦${def.stars}`,
          count: dxStats.counts[def.stars] || 0,
          color: def.color,
        }))
        .concat([{ label: '無', count: dxStats.counts[0] || 0, color: '#64748b' }]),
      curY + 264
    );
  } else {
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `700 12.5px ${FONT_STACK}`;
    ctx.fillText('DX 星星：目前檢視數據未包含 DX Score（例如好友模式）', p2X + 20, curY + 292);
  }

  const p3X = p2X + p2W + panelGap;
  drawAnalysisPanel(p3X, p3W, '配置標籤雷達（Top 6）');
  const tagStats = computeTagStats(allB50, dxrMeta)
    .slice()
    .sort((a, b) => b.count - a.count || b.avgAchv - a.avgAchv)
    .slice(0, 6);
  if (tagStats.length < 3) {
    ctx.textAlign = 'center';
    ctx.fillStyle = pal.inkMuted;
    ctx.font = `700 14px ${FONT_STACK}`;
    ctx.fillText(
      dxrMeta ? 'B50 配對到少於 3 個配置標籤' : '未載入 DXRating 標籤資料',
      p3X + p3W / 2,
      curY + analysisH / 2 - 8
    );
    ctx.font = `600 12px ${FONT_STACK}`;
    ctx.fillText(
      dxrMeta ? '需要更多高難度標籤譜面先可畫雷達圖' : '喺面板撳「🏷️ 載入標籤/別名」後再匯出即可顯示',
      p3X + p3W / 2,
      curY + analysisH / 2 + 18
    );
    ctx.textAlign = 'left';
  } else {
    const cx = p3X + p3W / 2;
    const cy = curY + analysisH / 2 + 14;
    const maxR = Math.min(p3W, analysisH - 80) * 0.36;
    const n = tagStats.length;
    const ang = (i) => -Math.PI / 2 + (Math.PI * 2 * i) / n;

    for (let ring = 1; ring <= 4; ring++) {
      const rr = (maxR * ring) / 4;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const px = cx + Math.cos(ang(i)) * rr;
        const py = cy + Math.sin(ang(i)) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = pal.gridLine;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang(i)) * maxR, cy + Math.sin(ang(i)) * maxR);
      ctx.stroke();
    }
    const minA = Math.min(96.5, ...tagStats.map((t) => t.avgAchv - 0.5));
    const maxA = 101.0;
    ctx.beginPath();
    tagStats.forEach((t, i) => {
      const ratio = Math.max(0.18, Math.min(1, (t.avgAchv - minA) / (maxA - minA)));
      const px = cx + Math.cos(ang(i)) * maxR * ratio;
      const py = cy + Math.sin(ang(i)) * maxR * ratio;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = pal.isDark ? 'rgba(56, 189, 248, 0.30)' : 'rgba(14, 165, 233, 0.25)';
    ctx.fill();
    ctx.strokeStyle = pal.accentA;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    tagStats.forEach((t, i) => {
      const ratio = Math.max(0.18, Math.min(1, (t.avgAchv - minA) / (maxA - minA)));
      const dx = cx + Math.cos(ang(i)) * maxR * ratio;
      const dy = cy + Math.sin(ang(i)) * maxR * ratio;
      ctx.fillStyle = pal.accentB;
      ctx.beginPath();
      ctx.arc(dx, dy, 4, 0, Math.PI * 2);
      ctx.fill();

      const lx = cx + Math.cos(ang(i)) * (maxR + 30);
      const ly = cy + Math.sin(ang(i)) * (maxR + 24);
      ctx.textAlign = 'center';
      ctx.fillStyle = pal.ink;
      ctx.font = `800 12px ${FONT_STACK}`;
      ctx.fillText(truncateCanvasText(ctx, t.name, 96), lx, ly - 7);
      ctx.fillStyle = pal.accentA;
      ctx.font = `700 11px ${FONT_STACK}`;
      ctx.fillText(`${t.avgAchv.toFixed(2)}%`, lx, ly + 8);
    });
    ctx.textAlign = 'left';
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = pal.inkMuted;
  ctx.font = `600 13px ${FONT_STACK}`;
  ctx.fillText(
    `Generated privately by maimai B50 Private Userscript · 定數來源：${SOURCE_LABELS[activeSource] || 'Local DB'} · 僅供個人瀏覽與分享（不含官方角色素材）`,
    W / 2,
    H - 22
  );
  ctx.textAlign = 'left';
  return canvas;
}

  // --- [Module: styles.mjs] ---
// =========================================================================
// 方案 B：兩段式介面樣式（開頁只注入 FAB_STYLES < 2KB；首次打開彈窗先掛載 MODAL_STYLES）
// 並為長列表卡片啟用 content-visibility: auto 跳過螢幕外排版開銷
// =========================================================================

const FAB_STYLES = `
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
    padding: 11px 18px;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.35);
    background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%);
    color: #f8fafc;
    font-size: 15.5px;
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
  .toast {
    position: fixed;
    top: max(14px, env(safe-area-inset-top, 0px));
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
`;

const MODAL_STYLES = `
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
    gap: 10px;
    padding: 12px 18px;
    background: linear-gradient(90deg, rgba(30, 41, 59, 0.98), rgba(15, 23, 42, 0.98));
    border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    flex-wrap: wrap;
  }
  .title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; flex-wrap: wrap; }
  .title {
    font-size: 16.5px;
    font-weight: 800;
    background: linear-gradient(90deg, #38bdf8, #c084fc);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
    white-space: nowrap;
  }
  .header-rt {
    display: none;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: #7dd3fc;
    background: rgba(56, 189, 248, 0.14);
    border: 1px solid rgba(56, 189, 248, 0.35);
    white-space: nowrap;
  }
  .meta { font-size: 12px; color: #94a3b8; }
  .header-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .header-selects { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .btn-settings { display: none; }
  .btn-settings.active { border-color: #38bdf8; color: #7dd3fc; background: rgba(56, 189, 248, 0.14); }
  .lbl-short { display: none; }
  .lbl-full { display: inline; }
  .db-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 18px;
    background: rgba(15, 23, 42, 0.94);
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
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    margin-bottom: 12px;
  }
  .nav-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: #94a3b8;
  }
  .nav-current { display: inline-flex; align-items: center; gap: 5px; font-weight: 700; color: #cbd5e1; min-width: 0; }
  .nav-current b { color: #f8fafc; }
  .page-bar {
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 13px;
    background: rgba(15, 23, 42, 0.9);
    border: 1px solid rgba(148, 163, 184, 0.22);
  }
  .page-back-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 7px 12px;
    border-radius: 10px;
    border: 1px solid rgba(56, 189, 248, 0.45);
    background: rgba(56, 189, 248, 0.14);
    color: #7dd3fc;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
    flex-shrink: 0;
    transition: transform 0.12s ease, background 0.15s ease;
  }
  .page-back-btn:hover { background: rgba(56, 189, 248, 0.24); }
  .page-back-btn:active { transform: scale(0.95); }
  .page-bar-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14.5px;
    font-weight: 900;
    color: #f8fafc;
    min-width: 0;
  }
  .page-bar-ico {
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    background: var(--tab-bg, rgba(56, 189, 248, 0.14));
    font-size: 14px;
    flex-shrink: 0;
  }
  .page-bar-sub { font-size: 11px; font-weight: 700; color: #94a3b8; white-space: nowrap; flex-shrink: 0; }
  @keyframes maiTilePop {
    from { opacity: 0; transform: translateY(10px) scale(0.92); }
    to { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes maiSlideInRight {
    from { opacity: 0; transform: translateX(24px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes maiSlideInLeft {
    from { opacity: 0; transform: translateX(-20px); }
    to { opacity: 1; transform: translateX(0); }
  }
  @keyframes maiFadeSlideUp {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .mai-anim-right { animation: maiSlideInRight 0.26s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .mai-anim-left { animation: maiSlideInLeft 0.24s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .mai-anim-up { animation: maiFadeSlideUp 0.24s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .mai-anim-pop { animation: maiTilePop 0.24s cubic-bezier(0.22, 1, 0.36, 1) both; }
  .tile-stagger {
    animation: maiTilePop 0.26s cubic-bezier(0.22, 1, 0.36, 1) both;
    animation-delay: calc(var(--i, 0) * 26ms);
  }
  @media (prefers-reduced-motion: reduce) {
    .mai-anim-right, .mai-anim-left, .mai-anim-up, .mai-anim-pop, .tile-stagger { animation: none !important; }
    .seg-indicator { transition: none !important; }
  }
  .tabs {
    display: grid;
    grid-template-columns: repeat(9, minmax(0, 1fr));
    gap: 9px;
    width: 100%;
  }
  .tabs.two-up { grid-template-columns: repeat(2, minmax(0, 136px)); }
  .tab {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    aspect-ratio: 1 / 0.96;
    padding: 10px 6px;
    border-radius: 15px;
    border: 1.5px solid rgba(148, 163, 184, 0.22);
    background: linear-gradient(155deg, rgba(30, 41, 59, 0.96), rgba(15, 23, 42, 0.96));
    color: #cbd5e1;
    text-align: center;
    cursor: pointer;
    box-shadow: 0 4px 12px rgba(2, 6, 23, 0.35);
    transition: transform 0.12s, border-color 0.15s, box-shadow 0.15s, background 0.15s;
  }
  .tab:hover { border-color: var(--tab-accent, #38bdf8); transform: translateY(-1px); }
  .tab:active { transform: scale(0.96); }
  .tab:focus-visible { outline: 2px solid var(--tab-accent, #38bdf8); outline-offset: 2px; }
  .tab.active {
    background: linear-gradient(155deg, var(--tab-bg-active, rgba(56, 189, 248, 0.24)), rgba(15, 23, 42, 0.96));
    color: #f8fafc;
    border-color: var(--tab-accent, #38bdf8);
    box-shadow: 0 0 0 1px var(--tab-accent, #38bdf8), 0 8px 20px rgba(0, 0, 0, 0.45);
  }
  .tab.active::after {
    content: '';
    position: absolute;
    top: 7px;
    right: 7px;
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--tab-accent, #38bdf8);
    box-shadow: 0 0 8px var(--tab-accent, #38bdf8);
  }
  .tab-ico {
    width: 40px;
    height: 40px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 12px;
    background: var(--tab-bg, rgba(56, 189, 248, 0.14));
    font-size: 21px;
    line-height: 1;
  }
  .tab-lbl { font-size: 12.5px; font-weight: 800; line-height: 1.15; color: #f1f5f9; white-space: nowrap; }
  .tab-sub { font-size: 10.5px; font-weight: 600; color: #94a3b8; font-variant-numeric: tabular-nums; line-height: 1.1; white-space: nowrap; }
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
    cursor: pointer;
    content-visibility: auto;
    contain-intrinsic-size: auto 78px;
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
  .tbl-song-cell { display: flex; align-items: center; gap: 7px; min-width: 0; overflow: hidden; }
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
  .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; border: 1px solid rgba(148, 163, 184, 0.16); border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid rgba(148, 163, 184, 0.12); white-space: nowrap; }
  tbody tr:nth-child(even) td { background: rgba(30, 41, 59, 0.32); }
  th { background: #1e293b; color: #94a3b8; font-weight: 700; position: sticky; top: 0; z-index: 1; }
  tr:hover td { background: rgba(51, 65, 85, 0.45); }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.name-col { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .col-compact { display: none; }
  .tbl-meta-line { display: inline-flex; align-items: center; gap: 3px; font-variant-numeric: tabular-nums; }
  .tbl-score-sub { display: inline-flex; align-items: center; gap: 3px; margin-left: 3px; font-size: 10px; color: #cbd5e1; font-weight: 700; }
  .suggest-target-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 3px;
    padding: 3px 7px;
    border-radius: 6px;
    background: rgba(16, 185, 129, 0.12);
    border: 1px solid rgba(52, 211, 153, 0.3);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .suggest-target-name { color: #7dd3fc; font-weight: 800; }
  .suggest-target-delta { color: #4ade80; font-weight: 900; }
  .suggest-target-cost { color: #cbd5e1; font-weight: 600; }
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
  .tag-row { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 2px; }
  .tag-pill {
    display: inline-block;
    padding: 0 5px;
    border-radius: 999px;
    font-size: 9.5px;
    font-weight: 700;
    line-height: 1.5;
    color: var(--tag-color, #7dd3fc);
    background: rgba(15, 23, 42, 0.7);
    border: 1px solid color-mix(in srgb, var(--tag-color, #7dd3fc) 45%, transparent);
  }
  .tbl-song-btn {
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    color: #f1f5f9;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    min-width: 0;
    flex: 1;
  }
  .tbl-song-btn:hover { color: #7dd3fc; text-decoration: underline; }
  .detail-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2147483150;
    background: rgba(2, 6, 23, 0.78);
    backdrop-filter: blur(4px);
    display: none;
    align-items: center;
    justify-content: center;
    padding: max(12px, env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) max(12px, env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left, 0px));
  }
  .detail-backdrop.open { display: flex; }
  .detail-card {
    width: min(560px, 100%);
    max-height: 88vh;
    max-height: 88dvh;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
    background: #0f172a;
    border: 1px solid rgba(148, 163, 184, 0.3);
    border-radius: 16px;
    padding: 16px 18px 20px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.75);
  }
  .detail-head { display: flex; gap: 12px; align-items: flex-start; }
  .detail-cover { flex: 0 0 84px; width: 84px; height: 84px; border-radius: 10px; overflow: hidden; border: 1px solid rgba(148,163,184,0.28); background: #1e293b; display: flex; align-items: center; justify-content: center; }
  .detail-cover .cover-ph { font-size: 28px; }
  .detail-title { font-size: 16px; font-weight: 800; color: #f8fafc; line-height: 1.3; }
  .detail-meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; margin: 12px 0; }
  .detail-box { background: #1e293b; border: 1px solid rgba(148,163,184,0.16); border-radius: 9px; padding: 8px 10px; }
  .detail-box-label { font-size: 10.5px; color: #94a3b8; }
  .detail-box-val { font-size: 13px; font-weight: 800; color: #f1f5f9; font-variant-numeric: tabular-nums; word-break: break-word; }
  .note-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 5px; margin-top: 6px; }
  .note-cell { background: #1e293b; border-radius: 8px; padding: 6px 4px; text-align: center; border: 1px solid rgba(148,163,184,0.14); }
  .note-cell-k { font-size: 9.5px; color: #94a3b8; font-weight: 700; }
  .note-cell-v { font-size: 13px; font-weight: 800; color: #f8fafc; font-variant-numeric: tabular-nums; }
  .tag-detail-item { background: #1e293b; border-radius: 9px; padding: 7px 10px; border-left: 3px solid var(--tag-color, #7dd3fc); margin-top: 6px; font-size: 12px; }
  .tag-del { color: #64748b; text-decoration: line-through; }
  .alias-chip { display: inline-block; padding: 2px 7px; border-radius: 999px; background: #1e293b; border: 1px solid #334155; color: #cbd5e1; font-size: 11px; margin: 2px 3px 2px 0; }
  .seg-track {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--seg-count, 3), minmax(0, 1fr));
    background: rgba(15, 23, 42, 0.92);
    border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 14px;
    padding: 4px;
    margin-bottom: 12px;
    overflow: hidden;
  }
  .stats-seg { max-width: 560px; }
  .sug-seg { max-width: 480px; }
  .seg-indicator {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 4px;
    width: calc((100% - 8px) / var(--seg-count, 3));
    border-radius: 10px;
    background: var(--seg-active-bg, linear-gradient(135deg, rgba(56, 189, 248, 0.28), rgba(168, 85, 247, 0.26)));
    border: 1px solid var(--seg-active-border, rgba(56, 189, 248, 0.65));
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
    transform: translateX(calc(var(--seg-idx, 0) * 100%));
    transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
  }
  .seg-btn {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 7px 4px;
    border: none;
    background: transparent;
    color: #94a3b8;
    font-size: 12px;
    font-weight: 800;
    cursor: pointer;
    border-radius: 10px;
    transition: color 0.18s ease, transform 0.12s ease;
  }
  .seg-btn:hover { color: #e2e8f0; }
  .seg-btn:active { transform: scale(0.94); }
  .seg-btn:focus-visible { outline: 2px solid #38bdf8; outline-offset: -2px; }
  .seg-btn.active { color: #f8fafc; }
  .seg-btn.row-btn { flex-direction: row; gap: 5px; padding: 9px 8px; }
  .seg-ico { font-size: 15px; line-height: 1; }
  .seg-lbl { font-size: 11px; line-height: 1.15; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .seg-btn.row-btn .seg-lbl { font-size: 12.5px; }
  .bar-row { margin-bottom: 9px; }
  .bar-top { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; font-variant-numeric: tabular-nums; }
  .bar-track { height: 9px; border-radius: 999px; background: #0f172a; border: 1px solid rgba(148,163,184,0.14); overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #38bdf8, #a855f7); }
  .plate-card { background: #1e293b; border: 1px solid rgba(148,163,184,0.18); border-radius: 12px; padding: 12px 14px; margin-bottom: 12px; }
  .matrix-full { color: #4ade80; font-weight: 800; }
  .missing-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px; margin-top: 8px; }
  .missing-item { display: flex; justify-content: space-between; align-items: center; gap: 6px; padding: 6px 8px; background: #0f172a; border: 1px solid rgba(148,163,184,0.15); border-radius: 7px; font-size: 11.5px; cursor: pointer; }
  .missing-item:hover { border-color: #38bdf8; }
  .arcades-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 10px; }
  .arcade-card {
    background: #1e293b;
    border: 1px solid rgba(148,163,184,0.18);
    border-radius: 12px;
    padding: 11px 13px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    content-visibility: auto;
    contain-intrinsic-size: auto 116px;
  }
  .arcade-name { font-size: 13.5px; font-weight: 800; color: #f8fafc; line-height: 1.3; }
  .arcade-addr { font-size: 11.5px; color: #94a3b8; line-height: 1.35; }
  .arcade-badges { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .arcade-links { display: flex; gap: 6px; margin-top: auto; padding-top: 4px; flex-wrap: wrap; }
  .arcade-link { display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 7px; background: #0f172a; border: 1px solid #334155; color: #7dd3fc; text-decoration: none; font-size: 11px; font-weight: 700; }
  .arcade-link:hover { border-color: #38bdf8; background: rgba(56, 189, 248, 0.12); }
  .badge-cnt { background: rgba(34, 197, 94, 0.18); color: #86efac; border: 1px solid rgba(34, 197, 94, 0.35); }
  .badge-dist { background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.35); }
  .badge-reg { background: rgba(168, 85, 247, 0.18); color: #d8b4fe; border: 1px solid rgba(168, 85, 247, 0.35); }
  .arcade-en { font-size: 10.5px; color: #64748b; font-weight: 500; margin-top: -2px; }
  .pc-scan-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 10px; }
  .pc-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 8px; }
  .pc-card {
    display: flex;
    align-items: center;
    gap: 10px;
    background: #1e293b;
    border: 1px solid rgba(148, 163, 184, 0.16);
    border-left: 4px solid var(--diff-color, #a855f7);
    border-radius: 10px;
    padding: 8px 10px;
    cursor: pointer;
    min-width: 0;
    content-visibility: auto;
    contain-intrinsic-size: auto 74px;
  }
  .pc-card:hover { border-color: rgba(148, 163, 184, 0.42); }
  .pc-rank { font-size: 12px; font-weight: 800; color: #94a3b8; width: 28px; text-align: center; flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .pc-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .pc-title { font-size: 13.5px; font-weight: 700; color: #f8fafc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pc-sub { font-size: 11px; color: #94a3b8; font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pc-bar-track { height: 5px; border-radius: 999px; background: #0f172a; overflow: hidden; margin-top: 2px; }
  .pc-bar-fill { height: 100%; border-radius: 999px; }
  .pc-pill {
    flex-shrink: 0;
    min-width: 52px;
    text-align: center;
    padding: 5px 8px;
    border-radius: 10px;
    font-weight: 900;
    font-size: 15px;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .pc-pill small { display: block; font-size: 9.5px; font-weight: 700; opacity: 0.85; }
  .pc-mini-tag { color: #93c5fd; font-weight: 700; margin-left: 4px; }
  .btn-danger { background: rgba(239, 68, 68, 0.2); border-color: rgba(239, 68, 68, 0.45); color: #fecaca; }
  .btn-danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.3); }
  .board-pills { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 10px; }
  .board-pill {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    min-width: 52px;
    padding: 4px 7px;
    border-radius: 8px;
    background: #0f172a;
    border: 1px solid rgba(148, 163, 184, 0.22);
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }
  .board-pill-k { font-size: 9.5px; font-weight: 800; color: #94a3b8; }
  .board-pill-v { font-size: 12.5px; font-weight: 900; color: #f8fafc; }
  .board-row { display: flex; gap: 8px; align-items: flex-start; margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(148, 163, 184, 0.14); }
  .board-row-lbl { flex: 0 0 38px; font-size: 18px; font-weight: 900; color: #7dd3fc; font-variant-numeric: tabular-nums; padding-top: 4px; text-align: center; }
  .board-tiles { flex: 1; display: grid; grid-template-columns: repeat(auto-fill, minmax(56px, 1fr)); gap: 5px; min-width: 0; }
  .board-tile {
    position: relative;
    aspect-ratio: 1 / 1;
    border-radius: 7px;
    overflow: hidden;
    border: 2px solid var(--diff-color, #a855f7);
    background: #0f172a;
    cursor: pointer;
  }
  .board-tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .board-tile .cover-ph { font-size: 14px; }
  .board-tile-scrim {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-weight: 900;
    font-size: 11px;
    letter-spacing: -0.02em;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.95);
    pointer-events: none;
  }
  .board-tile.unplayed .board-tile-scrim { background: rgba(2, 6, 23, 0.78); color: #64748b; font-size: 10px; }
  .board-tile.rank-low .board-tile-scrim { background: rgba(15, 23, 42, 0.62); color: #e2e8f0; }
  .board-tile.rank-s .board-tile-scrim { background: rgba(245, 158, 11, 0.25); color: #fde68a; }
  .board-tile.rank-ss .board-tile-scrim { background: rgba(251, 146, 60, 0.26); color: #fed7aa; }
  .board-tile.rank-sss .board-tile-scrim { background: rgba(56, 189, 248, 0.28); color: #e0f2fe; }
  .board-tile.rank-sssp .board-tile-scrim { background: linear-gradient(135deg, rgba(244, 114, 182, 0.3), rgba(56, 189, 248, 0.3), rgba(250, 204, 21, 0.32)); color: #fff; }
  .board-tile-ct {
    position: absolute;
    top: 1px;
    right: 1px;
    padding: 0 3px;
    border-radius: 3px;
    font-size: 8px;
    font-weight: 900;
    background: rgba(2, 6, 23, 0.8);
    color: #fdba74;
  }
  .board-tile-ct.std { color: #7dd3fc; }
  .board-tile-fc {
    position: absolute;
    bottom: 1px;
    right: 1px;
    padding: 0 3px;
    border-radius: 3px;
    font-size: 8px;
    font-weight: 900;
    background: rgba(2, 6, 23, 0.85);
    color: #6ee7b7;
  }
  .board-tile-fc.ap { color: #fde047; }
  .unplayed-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    margin-top: 3px;
    padding: 3px 7px;
    border-radius: 6px;
    background: rgba(56, 189, 248, 0.12);
    border: 1px solid rgba(56, 189, 248, 0.32);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .poster-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2147483180;
    background: rgba(2, 6, 23, 0.88);
    backdrop-filter: blur(5px);
    display: none;
    align-items: center;
    justify-content: center;
    padding: max(12px, env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) max(12px, env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left, 0px));
  }
  .poster-backdrop.open { display: flex; }
  .poster-card {
    width: min(760px, 100%);
    max-height: 92dvh;
    display: flex;
    flex-direction: column;
    background: #0f172a;
    border: 1px solid rgba(148, 163, 184, 0.3);
    border-radius: 14px;
    overflow: hidden;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.8);
  }
  .poster-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid rgba(148, 163, 184, 0.16); }
  .poster-body { flex: 1; overflow: auto; -webkit-overflow-scrolling: touch; padding: 12px; text-align: center; background: #020617; }
  .poster-body img { max-width: 100%; height: auto; border-radius: 8px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.6); }
  .poster-foot { display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex-wrap: wrap; padding: 10px 14px; border-top: 1px solid rgba(148, 163, 184, 0.16); }
  .p-lbl { display: none; }
  @media (max-width: 960px), (max-height: 540px) {
    .col-wide { display: none; }
    .col-compact { display: table-cell; }
    table.b50-tbl th, table.b50-tbl td { padding: 5px 5px; font-size: 11.5px; }
    table.b50-tbl th.num, table.b50-tbl td.num { width: 1%; }
    table.b50-tbl th.col-compact, table.b50-tbl td.col-compact { width: 1%; }
    table.b50-tbl td.name-col { width: 100%; max-width: 0; }
    table.b50-tbl .tbl-cover-wrap { flex: 0 0 24px; width: 24px; height: 24px; }
    table.b50-tbl .tbl-score-sub { display: flex; margin-left: 0; justify-content: flex-end; gap: 3px; line-height: 1.15; margin-top: 1px; }
  }
  @media (max-width: 640px), (max-height: 540px) {
    .backdrop { padding: 0; align-items: stretch; }
    .modal {
      width: 100%;
      height: 100vh;
      height: 100dvh;
      max-height: 100dvh;
      border-radius: 0;
      border: none;
    }
    .header {
      padding: max(8px, env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) 8px max(12px, env(safe-area-inset-left, 0px));
      gap: 6px;
      flex-wrap: nowrap;
    }
    .header-rt { display: inline-flex; }
    .header .meta { display: none; }
    .title { font-size: 15px; }
    .lbl-full { display: none; }
    .lbl-short { display: inline; }
    .btn-settings { display: inline-flex; padding: 6px 9px; }
    .header .btn { padding: 6px 10px; font-size: 12px; }
    .btn-close { width: 32px; height: 32px; font-size: 18px; }
    .header-selects { display: none; width: 100%; order: 3; }
    .modal.settings-open .header { flex-wrap: wrap; }
    .modal.settings-open .header-selects { display: flex; padding-top: 6px; }
    .db-bar {
      display: none;
      padding: 8px max(12px, env(safe-area-inset-right, 0px)) 8px max(12px, env(safe-area-inset-left, 0px));
      font-size: 12px;
    }
    .modal.settings-open .db-bar { display: flex; }
    .body {
      padding: 9px max(12px, env(safe-area-inset-right, 0px)) max(16px, env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left, 0px));
      -webkit-overflow-scrolling: touch;
    }
    .stats-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-bottom: 9px; }
    .stat-card { padding: 8px 9px; border-radius: 10px; }
    .stat-val { font-size: 18px; }
    .stat-label { font-size: 10.5px; margin-bottom: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .stat-sub { font-size: 10px; }
    .toolbar { gap: 8px; margin-bottom: 10px; }
    .section-head { margin: 10px 0 7px; }
    .section-title { font-size: 13.5px; }
    .section-sub { font-size: 11.5px; }
    .detail-card { padding: 14px 15px 18px; max-height: 92dvh; }
    .plate-card table th:first-child,
    .plate-card table td:first-child { position: sticky; left: 0; background: #1e293b; z-index: 2; }
  }
  @media (max-height: 540px) and (orientation: landscape) {
    .header, .db-bar, .body {
      padding-left: max(16px, env(safe-area-inset-left, 0px));
      padding-right: max(16px, env(safe-area-inset-right, 0px));
    }
    .header { padding-top: max(6px, env(safe-area-inset-top, 0px)); padding-bottom: 6px; }
    .stat-val { font-size: 17px; }
    .tabs { grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 6px; }
    .tabs.two-up { grid-template-columns: repeat(2, minmax(0, 112px)); }
    .tab { aspect-ratio: 1 / 0.88; padding: 5px 2px; gap: 3px; border-radius: 11px; }
    .tab-ico { width: 28px; height: 28px; font-size: 15px; border-radius: 8px; }
    .tab-lbl { font-size: 10.5px; }
    .tab-sub { display: none; }
    .seg-btn { padding: 5px 3px; }
    .seg-btn.row-btn { padding: 7px 4px; }
    .cards-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .arcades-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .song-card { padding: 6px 8px; gap: 8px; }
    .cover-wrap { flex: 0 0 46px; width: 46px; height: 46px; }
    .card-rt { font-size: 15px; }
    .plate-card table th, .plate-card table td { padding: 4px 5px; font-size: 11px; }
  }
  @media (max-width: 640px) and (min-height: 541px) {
    .body.screen-menu .filters,
    .body.screen-menu #results-area,
    .body.screen-menu .export-row,
    .body.screen-menu .drawer,
    .body.screen-menu .page-bar { display: none; }
    .body.screen-page .nav-head,
    .body.screen-page .tabs { display: none; }
    .body.screen-page .page-bar { display: flex; }
    .tabs { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .tabs.two-up { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 280px; }
    .tab { aspect-ratio: 1 / 1; padding: 10px 6px; gap: 6px; border-radius: 16px; }
    .tab-ico { width: 44px; height: 44px; font-size: 24px; border-radius: 13px; }
    .tab-lbl { font-size: 13.5px; }
    .tab-sub { font-size: 11px; }
    .stats-seg { max-width: none; }
    .sug-seg { max-width: none; }
    .seg-btn.row-btn { padding: 9px 4px; gap: 4px; }
    .seg-btn.row-btn .seg-lbl { font-size: 12.5px; }
  }
  @media (max-width: 640px) and (orientation: portrait) {
    select, input[type="text"], textarea { font-size: 16px; padding: 7px 10px; }
    .nav-head { padding: 0 2px; }
    .filters { width: 100%; }
    #inp-search, #inp-arcade-search, #inp-pc-search { flex: 1 1 140px; width: auto !important; min-width: 120px; }
    .filters .btn { padding: 8px 11px; font-size: 13px; }
    .cards-grid, .arcades-grid, .pc-list { grid-template-columns: 1fr; gap: 9px; }
    .pc-title { font-size: 14.5px; }
    .pc-pill { min-width: 56px; font-size: 16px; }
    .song-card { padding: 10px 11px; gap: 11px; align-items: center; }
    .cover-wrap { flex: 0 0 64px; width: 64px; height: 64px; }
    .card-rank { font-size: 12.5px; }
    .badge { font-size: 10.5px; padding: 1.5px 5px; }
    .card-name {
      font-size: 15px;
      line-height: 1.28;
      white-space: normal;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
    }
    .tag-pill { font-size: 10.5px; padding: 1px 6px; }
    .card-achv { font-size: 13.5px; }
    .card-rank-title { font-size: 11.5px; }
    .card-rt { font-size: 20px; }
    .card-lv { font-size: 11.5px; }
    .suggest-target-row { font-size: 13px; padding: 5px 9px; margin-top: 4px; }
    .stat-val { font-size: 19px; }
    .stat-label { font-size: 11px; }
    .stat-sub { font-size: 10.5px; }
    .arcade-name { font-size: 15px; }
    .arcade-addr { font-size: 12.5px; }
    .arcade-link { padding: 7px 11px; font-size: 12.5px; }
    .detail-title { font-size: 17px; }
    .note-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .detail-meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .export-row .btn { padding: 8px 11px; font-size: 12.5px; }
    .p-lbl { display: inline; }
    table.b50-tbl, table.b50-tbl tbody { display: block; width: 100%; }
    table.b50-tbl thead { display: none; }
    table.b50-tbl tr {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) auto;
      grid-template-areas:
        "rank song rt"
        "meta meta score";
      align-items: center;
      gap: 4px 8px;
      padding: 9px 10px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    }
    table.b50-tbl.is-suggest tr {
      grid-template-columns: 28px minmax(0, 1fr) auto auto;
      grid-template-areas:
        "rank song song rt"
        "meta meta score score"
        "target target delta cost";
      gap: 4px 6px;
    }
    table.b50-tbl td { display: block; border: none; padding: 0; width: auto !important; max-width: none !important; text-align: left; }
    table.b50-tbl td.col-wide { display: none; }
    table.b50-tbl td.td-rank { grid-area: rank; font-size: 13px; font-weight: 800; color: #94a3b8; text-align: center; }
    table.b50-tbl td.td-song { grid-area: song; min-width: 0; }
    table.b50-tbl .tbl-cover-wrap { flex: 0 0 28px; width: 28px; height: 28px; }
    table.b50-tbl .tbl-song-btn { font-size: 14px; font-weight: 700; }
    table.b50-tbl td.td-rt { grid-area: rt; font-size: 17px; font-weight: 900; text-align: right; }
    table.b50-tbl td.td-meta { grid-area: meta; font-size: 12px; }
    table.b50-tbl td.td-score { grid-area: score; font-size: 13px; font-weight: 700; text-align: right; }
    table.b50-tbl .tbl-score-sub { display: inline-flex; margin-left: 5px; font-size: 11px; margin-top: 0; }
    table.b50-tbl td.td-target {
      grid-area: target;
      font-size: 12.5px;
      text-align: left;
      background: rgba(16, 185, 129, 0.14);
      border-radius: 6px 0 0 6px;
      padding: 4px 4px 4px 8px;
    }
    table.b50-tbl td.td-delta {
      grid-area: delta;
      font-size: 12.5px;
      text-align: right;
      background: rgba(16, 185, 129, 0.14);
      padding: 4px 6px;
    }
    table.b50-tbl td.td-cost {
      grid-area: cost;
      font-size: 12.5px;
      font-weight: 700;
      color: #e2e8f0;
      text-align: right;
      background: rgba(16, 185, 129, 0.14);
      border-radius: 0 6px 6px 0;
      padding: 4px 8px 4px 4px;
    }
  }
  .pager-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
    padding: 8px 10px;
    border-radius: 10px;
    background: #1e293b;
    border: 1px solid rgba(148, 163, 184, 0.18);
  }
  .copy-fallback-ta {
    width: 100%;
    min-height: 240px;
    margin-top: 10px;
    padding: 10px;
    border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.35);
    background: #020617;
    color: #f1f5f9;
    font-size: 14px;
    line-height: 1.45;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    box-sizing: border-box;
  }
  .btn-clear-inline { color: #fca5a5; }
`;

  // --- [Module: app.mjs] ---
// =========================================================================
// 主程式入口（v2.0.0：極輕量惰性啟動 + 被動零請求同步 + 差量更新 + 封面圖庫快取）
// =========================================================================

if (window.top === window.self && ALLOWED_ORIGINS.includes(location.origin)) {
  const path = location.pathname;
  const isIgnoredPage =
    path === '/maimai-mobile/' ||
    path.startsWith('/maimai-mobile/error') ||
    path.startsWith('/maimai-mobile/submit') ||
    path.startsWith('/maimai-mobile/aimeList');

  if (!isIgnoredPage && !document.getElementById('mai-b50-private-host')) {
    // -----------------------------------------------------------------------
    // 方案 B 第 1 段：開頁零大 JSON 解析、零完整彈窗 DOM、僅讀取 <200B boot_meta_v2
    // -----------------------------------------------------------------------
    const bootMeta = loadBootMeta(getRegionFromOrigin());
    let savedPrefs = null;
    let cachesHydrated = false;
    let modalMounted = false;
    let passiveCapturedOnce = false;
    let legacyMigratedOnce = false;
    let hydratedScopeId = null;
    let activeExportSession = null;
    const confirmedScopesInSession = new Set();
    let syncChannel = null;
    if (typeof BroadcastChannel === 'function') {
      try {
        syncChannel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      } catch {
        syncChannel = null;
      }
    }

    const state = {
      open: false,
      loading: false,
      dbRefreshing: false,
      progressText: '',
      progressPct: 0,
      error: '',
      notice: '',
      tab: 'b50',
      viewMode: 'cards',
      showPageConstants: bootMeta.showPageConstants !== false,
      loadThirdPartyCovers: bootMeta.loadThirdPartyCovers !== false,
      dbSource: bootMeta.dbSource || 'auto',
      activeSource: null,
      sourceUpdatedAt: null,
      dbFetchedAt: null,
      dbSongCount: 0,
      usedFallbackSource: false,
      fallbackErrors: [],
      isExpiredCache: false,
      diffFilter: 'all',
      search: '',
      sortBy: 'rating',
      region: bootMeta.region || getRegionFromOrigin(),
      gameVer: bootMeta.gameVer || LATEST_DB_VERSION,
      isFallbackVer: false,
      dbVer: LATEST_DB_VERSION,
      activePlayerScope: bootMeta.activePlayerScope || null,
      hasUnnamedLegacyCache: false,
      identityStatus: 'pending',
      identityWarning: '',
      identityDomProfile: null,
      manualProfileSelected: false,
      availableLocalProfiles: [],
      pendingPartialSync: null,
      playlogGapDetected: false,
      rawRecords: [],
      profile: { playerName: null, officialRating: null },
      timestamp: null,
      playlogCursor: null,
      overridesText: '',
      baseDb: null,
      ratingData: typeof bootMeta.total === 'number' ? { total: bootMeta.total } : null,
      mode: 'self',
      friendsList: null,
      friendsLoading: false,
      friendsError: '',
      selectedFriend: null,
      friendRecords: [],
      friendRatingData: null,
      friendTimestamp: null,
      friendCache: {},
      dxrMeta: null,
      dxrMetaLoading: false,
      dxrMetaError: '',
      detailRecord: null,
      statsSubTab: 'plates',
      plateVer: String(Math.min(bootMeta.gameVer || LATEST_DB_VERSION, LATEST_DB_VERSION)),
      plateMissingCriterion: 'sss',
      showLowLevels: false,
      arcadesList: null,
      arcadesFetchedAt: null,
      arcadesLoading: false,
      arcadesError: '',
      arcadeCountry: 'HK',
      arcadeSearch: '',
      userCoords: null,
      gpsLoading: false,
      settingsOpen: false,
      playCounts: { byKey: {}, byIdx: {}, keyTs: {} },
      pcScanning: false,
      pcProgressText: '',
      pcProgressPct: 0,
      pcAbort: false,
      pcError: '',
      pcSort: 'desc',
      pcScope: 'all',
      pcDiffFilter: 'all',
      pcSearch: '',
      pcSingleLoading: false,
      boardLevel: '14',
      posterTheme: 'pastel',
      posterOpen: false,
      posterUrl: '',
      posterBlob: null,
      posterFileName: 'maimai-b50.png',
      posterTitle: '',
      posterGenerating: false,
      unplayedSort: 'easiest',
      navScreen: 'menu',
      navAnim: '',
      suggestMode: 'both',
      prevStatsSubIdx: 0,
      prevSuggestModeIdx: 1,
      tablePage: 1,
      tablePageSize: 100,
      tableShowAll: false,
      tableRangeStart: null,
      tableRangeEnd: null,
    };

    const displayedRecordsMap = new Map();

    // 僅建立極輕量 FAB 按鈕與 Toast（CSS < 2 KB）
    const host = document.createElement('div');
    host.id = 'mai-b50-private-host';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${FAB_STYLES}</style>
      <button type="button" class="fab" id="fab" title="開啟 B50 檢視器 (Alt+B)">
        <span class="fab-dot"></span>
        <span>B50</span>
        <span class="fab-rt" id="fab-rt"></span>
      </button>
      <div class="toast" id="toast"></div>`;
    document.body.appendChild(host);

    const $fab = shadow.getElementById('fab');
    const $fabRt = shadow.getElementById('fab-rt');
    const $toast = shadow.getElementById('toast');

    // 延遲掛載嘅彈窗節點參考
    let $backdrop = null;
    let $modal = null;
    let $header = null;
    let $dbBar = null;
    let $body = null;
    let $detailBackdrop = null;
    let $detailCard = null;
    let $posterBackdrop = null;
    let $posterCard = null;

    let toastTimer = null;
    function showToast(msg) {
      $toast.textContent = msg;
      $toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => $toast.classList.remove('show'), 2800);
    }

    function updateFab() {
      const total = state.ratingData && typeof state.ratingData.total === 'number'
        ? state.ratingData.total
        : null;
      $fabRt.textContent = total !== null ? `· ${total}` : '';
    }

    function getEffectiveCoverUrls(cu) {
      return filterCoverUrls(cu, state.loadThirdPartyCovers);
    }

    function resetPlayerScopedState() {
      state.rawRecords = [];
      state.profile = { playerName: null, officialRating: null };
      state.timestamp = null;
      state.playlogCursor = null;
      state.playlogGapDetected = false;
      state.overridesText = '';
      state.ratingData = null;
      state.playCounts = { byKey: {}, byIdx: {}, keyTs: {} };
      state.pcAbort = true;
      state.pcError = '';
      state.mode = 'self';
      state.selectedFriend = null;
      state.friendRecords = [];
      state.friendRatingData = null;
      state.friendTimestamp = null;
      state.friendCache = {};
      state.friendsList = null;
      state.tablePage = 1;
      state.tableShowAll = false;
      state.tableRangeStart = null;
      state.tableRangeEnd = null;
      state.pendingPartialSync = null;
      hydratedScopeId = null;
    }

    function cancelActiveExportSession() {
      if (activeExportSession) {
        try { activeExportSession.cancel(); } catch {}
        activeExportSession = null;
      }
      state.posterGenerating = false;
    }

    function makeAppCoverSession(allowStatic = state.loadThirdPartyCovers, opEpoch = getCacheEpoch()) {
      return createCoverLoadSession({
        allowThirdParty: allowStatic,
        isThirdPartyAllowed: () => Boolean(state.loadThirdPartyCovers),
        isGlobalEpochValid: () => isCurrentCacheEpoch(opEpoch),
      });
    }

    function refreshLocalProfilesList() {
      state.availableLocalProfiles = listStoredPlayerScopes();
    }

    function isSameNameRatingSuspicious(scopeId, domProfile) {
      if (!scopeId || typeof domProfile?.officialRating !== 'number') return false;
      const existing = lsGet(getScopedStorageKey('scores', scopeId), null);
      const cachedTotal = existing?.summary?.total;
      if (!existing || !Array.isArray(existing.records) || !existing.records.length) return false;
      if (typeof cachedTotal !== 'number') return false;
      // 注意：官方 Rating 並非身分鍵；僅喺差距極大時提示玩家確認是否切換咗同名帳號
      return Math.abs(cachedTotal - domProfile.officialRating) >= 500;
    }

    function ensurePrefsLoaded() {
      if (savedPrefs !== null) return savedPrefs;
      savedPrefs = lsGet('prefs', {}) || {};
      state.viewMode = savedPrefs.viewMode || 'cards';
      state.showPageConstants = savedPrefs.showPageConstants !== false;
      state.loadThirdPartyCovers = savedPrefs.loadThirdPartyCovers !== false;
      state.dbSource = savedPrefs.dbSource || 'auto';
      state.arcadeCountry = savedPrefs.arcadeCountry || 'HK';
      state.posterTheme = savedPrefs.posterTheme || 'pastel';
      state.suggestMode = savedPrefs.suggestMode || 'both';
      return savedPrefs;
    }

    function savePrefs(patch) {
      const cur = ensurePrefsLoaded();
      Object.assign(cur, patch);
      let ok = lsSet('prefs', cur);
      if (
        patch.showPageConstants !== undefined ||
        patch.dbSource !== undefined ||
        patch.loadThirdPartyCovers !== undefined
      ) {
        ok =
          trySaveBootMeta({
            showPageConstants: state.showPageConstants,
            loadThirdPartyCovers: state.loadThirdPartyCovers,
            dbSource: state.dbSource,
          }).ok && ok;
      }
      if (!ok) {
        showToast('⚠️ 設定無法寫入本地儲存（可能已滿或受私密模式限制）');
      }
      return ok;
    }

    function ensureLegacyMigrated(defaultRegion) {
      if (legacyMigratedOnce) return { migrated: false, scopeId: null, isUnnamed: false };
      legacyMigratedOnce = true;
      const mig = migrateLegacyUnscopedPlayerData(buildPlayerScopeKey, defaultRegion);
      if (mig.isUnnamed) state.hasUnnamedLegacyCache = true;
      return mig;
    }

    function loadScopeDataIntoState(scopeId) {
      if (!scopeId) {
        state.rawRecords = [];
        state.profile = { playerName: null, officialRating: null };
        state.timestamp = null;
        state.playlogCursor = null;
        state.playlogGapDetected = false;
        state.overridesText = '';
        state.ratingData = null;
        state.playCounts = { byKey: {}, byIdx: {}, keyTs: {} };
        hydratedScopeId = null;
        return;
      }
      const scoresKey = getScopedStorageKey('scores', scopeId);
      const ovKey = getScopedStorageKey('overrides', scopeId);
      const pcKey = getScopedStorageKey('play_counts_v1', scopeId);
      const gapKey = getScopedStorageKey('playlog_gap_v1', scopeId);

      const cachedScores = lsGet(scoresKey);
      if (cachedScores && Array.isArray(cachedScores.records) && cachedScores.records.length) {
        state.rawRecords = cachedScores.records;
        state.profile = cachedScores.profile || { playerName: null, officialRating: null };
        state.timestamp = cachedScores.timestamp || null;
        state.playlogCursor = cachedScores.playlogCursor || null;
        state.region = cachedScores.region || state.region;
        state.gameVer = cachedScores.gameVer || state.gameVer;
        state.ratingData = cachedScores.summary || null;
        state.plateVer = String(Math.min(state.gameVer, LATEST_DB_VERSION));
      } else {
        state.rawRecords = [];
        state.profile = { playerName: null, officialRating: null };
        state.timestamp = null;
        state.playlogCursor = null;
        state.ratingData = null;
      }
      state.playlogGapDetected = Boolean(lsGet(gapKey, false));
      state.overridesText = lsGet(ovKey, '') || '';
      const cachedPc = loadCachedWithTTL(pcKey);
      if (cachedPc && cachedPc.fresh && cachedPc.data && cachedPc.data.byKey) {
        const fallbackTs = cachedPc.expireAt ? cachedPc.expireAt - PC_CACHE_TTL_MS : 0;
        const pruned = pruneExpiredPlayCounts(
          cachedPc.data,
          Date.now(),
          PC_CACHE_TTL_MS,
          state.rawRecords,
          true,
          fallbackTs
        );
        state.playCounts = {
          byKey: pruned.byKey,
          byIdx: pruned.byIdx,
          keyTs: pruned.keyTs,
        };
        if (pruned.prunedCount > 0) {
          const expAt = computePlayCountsCacheExpireAt(state.playCounts, Date.now(), PC_CACHE_TTL_MS);
          saveCachedWithSizeGuard(pcKey, state.playCounts, PC_CACHE_TTL_MS, undefined, null, expAt);
        }
      } else {
        state.playCounts = { byKey: {}, byIdx: {}, keyTs: {} };
        if (cachedPc && !cachedPc.fresh) {
          lsRemove(pcKey);
        }
      }
      hydratedScopeId = scopeId;
    }

    function resolveActivePlayerScope(domProfile, region = getRegionFromOrigin()) {
      const reg = region === 'jp' ? 'jp' : 'intl';
      ensureLegacyMigrated(reg);
      refreshLocalProfilesList();
      state.identityDomProfile = domProfile || { playerName: null, officialRating: null };
      const baseScope = buildPlayerScopeKey(reg, domProfile);
      let switched = false;

      if (baseScope) {
        const targetScope =
          state.manualProfileSelected &&
          state.activePlayerScope &&
          state.activePlayerScope.startsWith(`${reg}_slot_`)
            ? state.activePlayerScope
            : baseScope;

        if (!confirmedScopesInSession.has(targetScope) && isSameNameRatingSuspicious(targetScope, domProfile)) {
          const existing = lsGet(getScopedStorageKey('scores', targetScope), null);
          resetPlayerScopedState();
          state.activePlayerScope = targetScope;
          state.identityStatus = 'needs_confirm';
          state.identityWarning = `官網未提供唯一玩家 ID；同名玩家「${domProfile.playerName}」嘅本地快取（${existing?.summary?.total ?? '-'}）與目前頁面公式 Rating（${domProfile.officialRating}）差距較大。為防混帳，已暫停自動顯示、匯出與合併，請先確認是否本人或建立獨立本機檔案。`;
          updateFab();
          return { scopeId: targetScope, hasIdentity: true, needsConfirm: true, switched: false };
        }

        if (state.activePlayerScope && state.activePlayerScope !== targetScope) {
          resetPlayerScopedState();
          switched = true;
        }
        state.activePlayerScope = targetScope;
        if (hydratedScopeId !== targetScope) {
          loadScopeDataIntoState(targetScope);
        }
        if (domProfile?.playerName) {
          state.profile.playerName = domProfile.playerName;
        }
        state.identityStatus = 'verified';
        state.identityWarning = '';
        trySaveBootMeta({
          activePlayerScope: targetScope,
          total: typeof state.ratingData?.total === 'number' ? state.ratingData.total : null,
          region: state.region,
          gameVer: state.gameVer,
        });
        updateFab();
        if (switched && modalMounted) {
          showToast(`已切換帳號：${domProfile.playerName}（已隔離舊帳號快取）`);
        }
        return { scopeId: targetScope, hasIdentity: true, needsConfirm: false, switched };
      }

      // 當前頁面 DOM 無玩家身分：嚴禁回退讀取或顯示上次玩家快取（避免混帳與誤覆蓋）
      if (state.manualProfileSelected && state.activePlayerScope && state.identityStatus === 'manual') {
        if (hydratedScopeId !== state.activePlayerScope) {
          loadScopeDataIntoState(state.activePlayerScope);
        }
        updateFab();
        return { scopeId: state.activePlayerScope, hasIdentity: false, needsConfirm: false, switched: false, manualView: true };
      }
      resetPlayerScopedState();
      state.activePlayerScope = null;
      state.identityStatus = 'unknown';
      state.identityWarning = '未能從目前頁面識別玩家身分，已暫停自動讀取、顯示與匯出，以避免混用其他帳號資料。';
      updateFab();
      return { scopeId: null, hasIdentity: false, needsConfirm: false, switched: false };
    }

    function confirmCurrentIdentityAndLoad(scopeId) {
      if (!scopeId) return;
      confirmedScopesInSession.add(scopeId);
      state.activePlayerScope = scopeId;
      state.identityStatus = 'verified';
      state.identityWarning = '';
      loadScopeDataIntoState(scopeId);
      if (state.identityDomProfile?.playerName) {
        state.profile.playerName = state.identityDomProfile.playerName;
      }
      trySaveBootMeta({
        activePlayerScope: scopeId,
        total: typeof state.ratingData?.total === 'number' ? state.ratingData.total : null,
        region: state.region,
        gameVer: state.gameVer,
      });
      updateFab();
      showToast('已確認本機玩家檔案');
      render();
      if (state.rawRecords.length && (!state.ratingData || !state.ratingData.newRecords)) {
        ensureDbAndRecalc(true);
      }
    }

    function selectManualLocalProfile(scopeId) {
      if (!scopeId) return;
      resetPlayerScopedState();
      state.activePlayerScope = scopeId;
      state.manualProfileSelected = true;
      confirmedScopesInSession.add(scopeId);
      loadScopeDataIntoState(scopeId);
      state.identityStatus = state.identityDomProfile?.playerName ? 'verified' : 'manual';
      state.identityWarning = state.identityDomProfile?.playerName
        ? ''
        : '目前為手動選取本地檔案檢視模式；同步更新前仍會重新核實登入帳號。';
      updateFab();
      render();
      if (state.rawRecords.length && (!state.ratingData || !state.ratingData.newRecords)) {
        ensureDbAndRecalc(true);
      }
    }

    function createNewLocalProfileSlot() {
      const reg = getRegionFromOrigin() === 'jp' ? 'jp' : 'intl';
      const slotId = `${reg}_slot_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      resetPlayerScopedState();
      state.activePlayerScope = slotId;
      state.manualProfileSelected = true;
      confirmedScopesInSession.add(slotId);
      state.identityStatus = state.identityDomProfile?.playerName ? 'verified' : 'unknown';
      state.identityWarning = '';
      if (state.identityDomProfile?.playerName) {
        state.profile.playerName = state.identityDomProfile.playerName;
      }
      updateFab();
      showToast('已建立獨立本機玩家檔案，請按擷取建立此帳號資料');
      render();
    }

    function hydrateScoresCache(domProfile = null) {
      const prof = domProfile || extractProfileFromDoc(document, path);
      return resolveActivePlayerScope(prof, getRegionFromOrigin());
    }

    function hydrateAllLocalCaches() {
      if (cachesHydrated) return;
      cachesHydrated = true;
      syncCacheEpochFromStorage();
      ensurePrefsLoaded();
      hydrateScoresCache();
      const cachedDxrMeta = loadCachedWithTTL('src_dxr_meta_v1');
      if (cachedDxrMeta && cachedDxrMeta.data && cachedDxrMeta.data.sheetMeta) {
        state.dxrMeta = decorateDxrMetaWithSearchIndex(cachedDxrMeta.data);
      }
      const cachedArcades = loadCachedWithTTL('arcades_v1');
      if (cachedArcades && cachedArcades.data && Array.isArray(cachedArcades.data.venues)) {
        state.arcadesList = indexArcadeVenues(cachedArcades.data.venues);
        state.arcadesFetchedAt = cachedArcades.data.fetchedAt || null;
      }
    }

    function persistPlaylogGapFlag(flag, expectedEpoch = null, scopeId = state.activePlayerScope) {
      if (expectedEpoch !== null && !isCurrentCacheEpoch(expectedEpoch)) return false;
      state.playlogGapDetected = Boolean(flag);
      if (!scopeId) return false;
      const key = getScopedStorageKey('playlog_gap_v1', scopeId);
      if (flag) return lsSet(key, true, expectedEpoch);
      return lsRemove(key, expectedEpoch);
    }

    function persistScoresSnapshot(expectedEpoch = null, scopeId = state.activePlayerScope, snapshot = null) {
      if (expectedEpoch !== null && !isCurrentCacheEpoch(expectedEpoch)) {
        return { ok: false, stale: true, scoresOk: false };
      }
      const recs = snapshot ? snapshot.records : state.rawRecords;
      if (!Array.isArray(recs) || !recs.length || !scopeId) {
        return { ok: false, stale: false, scoresOk: false };
      }
      const ratingObj = snapshot ? snapshot.ratingData : state.ratingData;
      const summary = ratingObj && ratingObj.newRecords
        ? {
            total: ratingObj.total,
            newSum: ratingObj.newSum,
            oldSum: ratingObj.oldSum,
          }
        : snapshot?.summary;
      const scoresKey = getScopedStorageKey('scores', scopeId);
      const payload = {
        records: recs,
        profile: snapshot ? snapshot.profile : state.profile,
        timestamp: snapshot ? snapshot.timestamp : state.timestamp,
        playlogCursor: snapshot ? snapshot.playlogCursor : state.playlogCursor,
        region: snapshot ? snapshot.region : state.region,
        gameVer: snapshot ? snapshot.gameVer : state.gameVer,
        summary,
      };
      // 先提交主成績快照；失敗時絕唔更新 boot_meta_v2 摘要，保持重開前後完全一致
      const scoresOk = lsSet(scoresKey, payload, expectedEpoch);
      if (!scoresOk) {
        return { ok: false, stale: expectedEpoch !== null && !isCurrentCacheEpoch(expectedEpoch), scoresOk: false };
      }
      const metaRes = trySaveBootMeta(
        {
          activePlayerScope: scopeId,
          total: summary ? summary.total : (typeof ratingObj?.total === 'number' ? ratingObj.total : null),
          region: payload.region,
          gameVer: payload.gameVer,
          showPageConstants: state.showPageConstants,
          loadThirdPartyCovers: state.loadThirdPartyCovers,
          dbSource: state.dbSource,
        },
        expectedEpoch
      );
      return { ok: scoresOk && metaRes.ok, stale: false, scoresOk: true };
    }

    function savePlayCountsCache(expectedEpoch = null, scopeId = state.activePlayerScope, pcData = state.playCounts) {
      if (expectedEpoch !== null && !isCurrentCacheEpoch(expectedEpoch)) return false;
      if (!scopeId) return false;
      const pcKey = getScopedStorageKey('play_counts_v1', scopeId);
      const expAt = computePlayCountsCacheExpireAt(pcData, Date.now(), PC_CACHE_TTL_MS);
      return saveCachedWithSizeGuard(pcKey, pcData, PC_CACHE_TTL_MS, undefined, expectedEpoch, expAt);
    }

    function resetRuntimeStateAfterClear() {
      cancelActiveExportSession();
      clearScraperCaches();
      cancelCoverPrewarm();
      confirmedScopesInSession.clear();
      state.pcAbort = true;
      state.loading = false;
      state.dbRefreshing = false;
      state.friendsLoading = false;
      state.dxrMetaLoading = false;
      state.arcadesLoading = false;
      state.pcScanning = false;
      state.pcSingleLoading = false;
      state.posterGenerating = false;

      savedPrefs = null;
      cachesHydrated = false;
      legacyMigratedOnce = false;
      state.activePlayerScope = null;
      state.hasUnnamedLegacyCache = false;
      state.identityStatus = 'pending';
      state.identityWarning = '';
      state.manualProfileSelected = false;
      state.availableLocalProfiles = [];
      resetPlayerScopedState();
      state.showPageConstants = true;
      state.loadThirdPartyCovers = true;
      state.dbSource = 'auto';
      state.baseDb = null;
      state.activeSource = null;
      state.sourceUpdatedAt = null;
      state.dbFetchedAt = null;
      state.dbSongCount = 0;
      state.usedFallbackSource = false;
      state.fallbackErrors = [];
      state.isExpiredCache = false;
      state.dxrMeta = null;
      state.dxrMetaError = '';
      state.arcadesList = null;
      state.arcadesFetchedAt = null;
      state.arcadesError = '';
      state.userCoords = null;
      state.notice = '';
      closePosterPreview();
      closeDetailModal();
      restorePageLevels();
      updateFab();
    }

    let lastHandledClearGen = 0;

    function handleExternalCacheClear(gen = getCacheEpoch()) {
      const synced = syncCacheEpochFromStorage();
      const targetGen = Math.max(synced.epoch, typeof gen === 'number' ? gen : 0);
      if (targetGen <= lastHandledClearGen && !synced.changed) return;
      lastHandledClearGen = targetGen;
      clearCoverCache({ skipIdbClear: true });
      resetRuntimeStateAfterClear();
      state.error = '';
      if (modalMounted) render();
      showToast('其他分頁已清除本地快取，已重置目前畫面');
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', (e) => {
        if (e && e.key === STORAGE_PREFIX + CLEAR_GEN_KEY) {
          const st = syncCacheEpochFromStorage();
          if (st.changed || st.epoch > lastHandledClearGen) {
            handleExternalCacheClear(st.epoch);
          }
        }
      });
    }
    if (syncChannel) {
      syncChannel.onmessage = (e) => {
        if (e?.data?.type === 'cache_cleared') {
          const st = syncCacheEpochFromStorage();
          const msgGen = typeof e.data.clearGen === 'number' ? e.data.clearGen : st.epoch;
          if (st.changed || msgGen > lastHandledClearGen) {
            handleExternalCacheClear(msgGen);
          }
        }
      };
    }

    async function clearAllLocalCache() {
      // 同步遞增並持久化跨分頁 clear_gen_v1、取消所有進行中匯出/預熱/請求，阻止清快取後任何分頁背景回寫
      const nextGen = bumpCacheEpoch({ persist: true });
      cancelActiveExportSession();
      clearScraperCaches();
      cancelCoverPrewarm();
      const lsOk = lsRemoveByPrefix({ preserveClearGen: true });
      if (syncChannel) {
        try {
          syncChannel.postMessage({ type: 'cache_cleared', clearGen: nextGen });
        } catch {}
      }
      const idbOk = await clearCoverCache();

      resetRuntimeStateAfterClear();
      state.error = !lsOk || !idbOk ? '清除部分本地快取失敗，請確認瀏覽器儲存權限。' : '';
      render();
      showToast(!lsOk || !idbOk ? '⚠️ 部分本地快取未能清除' : '已清除全部本地快取與封面圖庫');
    }

    function handleCoverError(e) {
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
    }

    function ensureModalMounted() {
      if (modalMounted) return;
      modalMounted = true;
      hydrateAllLocalCaches();

      const styleEl = document.createElement('style');
      styleEl.textContent = MODAL_STYLES;
      shadow.appendChild(styleEl);

      const tpl = document.createElement('div');
      tpl.innerHTML = `
        <div class="backdrop" id="backdrop">
          <div class="modal" id="modal" role="dialog" aria-modal="true" aria-label="maimai DX B50">
            <div class="header" id="header"></div>
            <div class="db-bar" id="db-bar"></div>
            <div class="body" id="body"></div>
          </div>
        </div>
        <div class="detail-backdrop" id="detail-backdrop" role="dialog" aria-modal="true" aria-label="譜面詳情">
          <div class="detail-card" id="detail-card"></div>
        </div>
        <div class="poster-backdrop" id="poster-backdrop" role="dialog" aria-modal="true" aria-label="圖片預覽">
          <div class="poster-card" id="poster-card"></div>
        </div>`;
      while (tpl.firstChild) shadow.appendChild(tpl.firstChild);

      $backdrop = shadow.getElementById('backdrop');
      $modal = shadow.getElementById('modal');
      $header = shadow.getElementById('header');
      $dbBar = shadow.getElementById('db-bar');
      $body = shadow.getElementById('body');
      $detailBackdrop = shadow.getElementById('detail-backdrop');
      $detailCard = shadow.getElementById('detail-card');
      $posterBackdrop = shadow.getElementById('poster-backdrop');
      $posterCard = shadow.getElementById('poster-card');

      $body.addEventListener('error', handleCoverError, true);
      $detailCard.addEventListener('error', handleCoverError, true);

      $body.addEventListener('click', (e) => {
        const trigger = e.target && e.target.closest ? e.target.closest('[data-detail-key]') : null;
        if (!trigger) return;
        const rec = displayedRecordsMap.get(trigger.dataset.detailKey);
        if (rec) openDetailModal(rec);
      });
      $body.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const trigger = e.target && e.target.closest ? e.target.closest('[data-detail-key]') : null;
        if (!trigger || trigger.tagName === 'BUTTON' || trigger.tagName === 'A') return;
        e.preventDefault();
        const rec = displayedRecordsMap.get(trigger.dataset.detailKey);
        if (rec) openDetailModal(rec);
      });

      $posterBackdrop.onclick = (e) => {
        if (e.target === $posterBackdrop) closePosterPreview();
      };
      $detailBackdrop.onclick = (e) => {
        if (e.target === $detailBackdrop) closeDetailModal();
      };
      $backdrop.onclick = (e) => {
        if (e.target === $backdrop) toggleModal(false);
      };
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

    function onDxrMetaExtracted(meta, expectedEpoch = getCacheEpoch()) {
      if (!isCurrentCacheEpoch(expectedEpoch)) return;
      state.dxrMeta = decorateDxrMetaWithSearchIndex(meta);
    }

    async function ensureDbAndRecalc(silent = false, forceRefresh = false) {
      const opEpoch = getCacheEpoch();
      const opScope = state.activePlayerScope;
      try {
        const dbInfo = await loadSongDatabase(
          state.gameVer,
          state.region,
          silent ? null : (msg) => setProgress(msg, state.progressPct),
          {
            preferredSource: state.dbSource,
            forceRefresh,
            shouldPersist: () => isCurrentCacheEpoch(opEpoch),
            onMetaExtracted: (meta) => onDxrMetaExtracted(meta, opEpoch),
          }
        );
        if (!isCurrentCacheEpoch(opEpoch)) return false;
        applyDbMeta(dbInfo);
        if (state.showPageConstants) {
          replacePageLevelsWithConstants(dbInfo.db, state.gameVer);
        }
        let saveOk = true;
        if (state.rawRecords.length && state.activePlayerScope === opScope) {
          state.ratingData = analyzeRating(
            dbInfo.db,
            state.rawRecords,
            state.region,
            state.gameVer,
            state.overridesText
          );
          const persisted = persistScoresSnapshot(opEpoch, opScope);
          saveOk = persisted.ok;
          if (!saveOk && !persisted.stale) {
            state.error = '本地儲存空間不足或受瀏覽器限制，更新後的計算摘要未能寫入 localStorage。';
          }
          updateFab();
          prewarmB50CoversIdle(state.ratingData, {
            allowThirdParty: state.loadThirdPartyCovers,
            isThirdPartyAllowed: () => Boolean(state.loadThirdPartyCovers),
            isGlobalEpochValid: () => isCurrentCacheEpoch(opEpoch),
          });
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
        if (modalMounted) render();
        return saveOk;
      } catch (e) {
        if (!isCurrentCacheEpoch(opEpoch)) return false;
        state.error = e.message || String(e);
        if (modalMounted) render();
        return false;
      }
    }

    async function refreshSongDbOnly() {
      if (state.dbRefreshing || state.loading) return;
      const opEpoch = getCacheEpoch();
      state.dbRefreshing = true;
      state.error = '';
      renderDbBar();
      try {
        await ensureDbAndRecalc(true, true);
        if (!isCurrentCacheEpoch(opEpoch)) return;
        if (!state.error) {
          const label = SOURCE_LABELS[state.activeSource] || state.activeSource;
          showToast(
            state.isExpiredCache
              ? `無法連線，暫用過期快取 (${label})`
              : `定數已更新：${label} (${state.dbSongCount} 組)`
          );
        }
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.dbRefreshing = false;
          renderDbBar();
        }
      }
    }

    async function loadFavoriteFriendsList(force = false) {
      if (state.friendsLoading) return;
      if (!force && Array.isArray(state.friendsList)) return;
      const opEpoch = getCacheEpoch();
      state.friendsLoading = true;
      state.friendsError = '';
      renderResults();
      try {
        const list = await fetchFavoriteFriends(path, document);
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.friendsList = list;
      } catch (e) {
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.friendsError = e.message || String(e);
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.friendsLoading = false;
          renderResults();
        }
      }
    }

    async function ensureDxrMeta(forceRefresh = false) {
      if (state.dxrMetaLoading) return;
      if (!forceRefresh && state.dxrMeta && state.dxrMeta.sheetMeta) return;
      const opEpoch = getCacheEpoch();
      const cached = loadCachedWithTTL('src_dxr_meta_v1');
      if (!forceRefresh && cached && cached.fresh && cached.data?.sheetMeta) {
        state.dxrMeta = decorateDxrMetaWithSearchIndex(cached.data);
        return;
      }
      state.dxrMetaLoading = true;
      state.dxrMetaError = '';
      if (state.detailRecord) renderDetailModal();
      if (state.tab === 'stats' && state.statsSubTab === 'tags') renderResults();
      try {
        const meta = await fetchDxrMetaFast(forceRefresh, () => isCurrentCacheEpoch(opEpoch));
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.dxrMeta = meta;
        showToast('已載入 DXRating 標籤、別名與譜面詳情');
      } catch (e) {
        if (!isCurrentCacheEpoch(opEpoch)) return;
        if (cached && cached.data?.sheetMeta) {
          state.dxrMeta = decorateDxrMetaWithSearchIndex(cached.data);
          state.dxrMetaError = `連線失敗，暫用過期快取（${e.message || e}）`;
        } else {
          state.dxrMetaError = `無法載入 DXRating 進階數據：${e.message || e}`;
        }
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.dxrMetaLoading = false;
          if (state.detailRecord) renderDetailModal();
          renderResults();
        }
      }
    }

    async function ensureArcades(forceRefresh = false) {
      if (state.arcadesLoading) return;
      if (!forceRefresh && Array.isArray(state.arcadesList) && state.arcadesList.length) return;
      const opEpoch = getCacheEpoch();
      const cached = loadCachedWithTTL('arcades_v1');
      if (!forceRefresh && cached && cached.fresh && Array.isArray(cached.data?.venues)) {
        state.arcadesList = indexArcadeVenues(cached.data.venues);
        state.arcadesFetchedAt = cached.data.fetchedAt || null;
        return;
      }
      state.arcadesLoading = true;
      state.arcadesError = '';
      renderResults();
      try {
        const parsed = await fetchArcadesFast(forceRefresh, () => isCurrentCacheEpoch(opEpoch));
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.arcadesList = parsed.venues;
        state.arcadesFetchedAt = parsed.fetchedAt;
        if (forceRefresh) showToast(`已更新 ${parsed.venues.length} 間 maimai 機舖`);
      } catch (e) {
        if (!isCurrentCacheEpoch(opEpoch)) return;
        if (cached && Array.isArray(cached.data?.venues)) {
          state.arcadesList = indexArcadeVenues(cached.data.venues);
          state.arcadesFetchedAt = cached.data.fetchedAt || null;
          state.arcadesError = `連線失敗，暫用過期快取（${e.message || e}）`;
        } else {
          state.arcadesError = `無法載入機舖資料：${e.message || e}`;
        }
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.arcadesLoading = false;
          renderResults();
        }
      }
    }

    function requestUserLocation() {
      if (!navigator.geolocation) {
        state.arcadesError = '呢個瀏覽器唔支援 GPS 定位，請改用下面「選擇香港地區」按距離排序。';
        renderResults();
        return;
      }
      const gpsBtn = shadow.getElementById('btn-arcade-gps');
      if (gpsBtn) {
        gpsBtn.disabled = true;
        gpsBtn.textContent = '定位中...';
      }
      state.gpsLoading = true;
      state.arcadesError = '';

      const handleSuccess = (pos) => {
        state.userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude, label: '目前位置' };
        state.gpsLoading = false;
        state.arcadesError = '';
        showToast('已取得定位，按距離由近至遠排序');
        renderResults();
      };

      const handleFinalError = (err) => {
        state.gpsLoading = false;
        const code = err && typeof err.code === 'number' ? err.code : 0;
        const rawMsg = err?.message ? `（${err.message}）` : '';
        if (code === 1) {
          state.arcadesError =
            `Safari 拒絕咗定位權限 [代碼 1]${rawMsg}。iOS 請同時檢查：「設定 → 私隱與保安 → 定位服務 → Safari 網站（使用 App 期間）」及「設定 → App → Safari → 位置」。Mac 請檢查：「系統設定 → 私隱與保安 → 定位服務 → Safari」（並確認開啟 Wi-Fi）。亦可直接揀下面「香港地區」計距離。`;
        } else if (code === 2) {
          state.arcadesError =
            `Safari 暫時搵唔到位置 [代碼 2 / POSITION_UNAVAILABLE]${rawMsg}（常見於室內、無 GPS 訊號或 Mac 未開 Wi-Fi）。建議直接用下面「香港地區」快速排序！`;
        } else if (code === 3) {
          state.arcadesError =
            `Safari 定位逾時 [代碼 3 / TIMEOUT]${rawMsg}。請移近窗邊／室外再試，或直接揀下面「香港地區」快速排序！`;
        } else {
          state.arcadesError = `未能取得定位${rawMsg}。建議直接揀下面「香港地區」快速排序！`;
        }
        renderResults();
      };

      navigator.geolocation.getCurrentPosition(
        handleSuccess,
        (err1) => {
          if (err1 && err1.code === 1) {
            handleFinalError(err1);
            return;
          }
          const btn2 = shadow.getElementById('btn-arcade-gps');
          if (btn2) btn2.textContent = '重試高精度定位...';
          navigator.geolocation.getCurrentPosition(handleSuccess, handleFinalError, {
            enableHighAccuracy: true,
            timeout: 18000,
            maximumAge: 0,
          });
        },
        { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }
      );
    }

    function getPlayCountEntry(rec) {
      if (!rec || !state.playCounts || !state.playCounts.byKey) return null;
      const k = getRecordKey(rec);
      const val = state.playCounts.byKey[k];
      if (!Array.isArray(val) || typeof val[0] !== 'number') return null;
      const ts = state.playCounts.keyTs?.[k];
      if (typeof ts === 'number' && !isTimestampFresh(ts, Date.now(), PC_CACHE_TTL_MS)) {
        return null;
      }
      return val;
    }

    function applyPlayCountsForIdx(idx, doc, sampleRecs) {
      const parsed = parseMusicDetailPlayCounts(doc);
      let hitCount = 0;
      const now = Date.now();
      if (!state.playCounts.keyTs) state.playCounts.keyTs = {};
      const sample = sampleRecs[0];
      if (sample) {
        for (const [diffStr, tuple] of Object.entries(parsed)) {
          const diff = parseInt(diffStr, 10);
          const k = getSongKey(sample.songName, sample.genre, sample.chartType, diff);
          state.playCounts.byKey[k] = tuple;
          state.playCounts.keyTs[k] = now;
          hitCount++;
        }
      }
      // 只有真正解析到至少 1 筆遊玩次數，先可以將 idx 標記為已完成
      if (idx && hitCount > 0) state.playCounts.byIdx[idx] = now;
      return hitCount;
    }

    async function fetchSinglePlayCount(rec) {
      if (!rec || !rec.idx || state.pcSingleLoading) return;
      const opEpoch = getCacheEpoch();
      const opScope = state.activePlayerScope;
      state.pcSingleLoading = true;
      renderDetailModal();
      try {
        const doc = await fetchPage(`/maimai-mobile/record/musicDetail/?idx=${encodeURIComponent(rec.idx)}`);
        if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) return;
        const n = applyPlayCountsForIdx(rec.idx, doc, [rec]);
        if (n > 0) {
          const saved = savePlayCountsCache(opEpoch, opScope);
          showToast(
            saved
              ? '已讀取該曲全部難度遊玩次數'
              : '⚠️ 已讀取遊玩次數，但寫入 localStorage 失敗（僅暫存於本頁）'
          );
        } else {
          showToast('頁面未顯示遊玩次數（未標記為已完成）');
        }
      } catch (e) {
        if (!isCurrentCacheEpoch(opEpoch)) return;
        showToast(`讀取失敗：${e.message || e}`);
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.pcSingleLoading = false;
          if (state.detailRecord) renderDetailModal();
          if (state.tab === 'plays' || state.tab === 'b50') renderResults();
        }
      }
    }

    function buildPlayCountQueue(scope) {
      const d = state.ratingData;
      let sourceRecords = state.rawRecords || [];
      const force = scope === 'b50_force';
      const now = Date.now();
      if (scope === 'b50' || scope === 'b50_force') {
        sourceRecords = d && d.newRecords
          ? d.newRecords.slice(0, d.newTopCount).concat(d.oldRecords.slice(0, d.oldTopCount))
          : [];
      } else if (scope === '13plus') {
        sourceRecords = d && d.newRecords
          ? d.newRecords.concat(d.oldRecords).filter((r) => r.level >= 13.0)
          : [];
      }
      const byIdx = new Map();
      for (const r of sourceRecords) {
        if (!r || !r.idx) continue;
        if (!byIdx.has(r.idx)) byIdx.set(r.idx, []);
        byIdx.get(r.idx).push(r);
      }
      const queue = [];
      byIdx.forEach((recs, idx) => {
        if (!force && isTimestampFresh(state.playCounts.byIdx[idx], now, PC_CACHE_TTL_MS)) return;
        queue.push({ idx, recs });
      });
      return queue;
    }

    function setPcProgress(text, pct) {
      state.pcProgressText = text;
      state.pcProgressPct = pct;
      const fill = shadow.getElementById('pc-prog-fill');
      const lbl = shadow.getElementById('pc-prog-label');
      const pctEl = shadow.getElementById('pc-prog-pct');
      if (fill && lbl && pctEl) {
        fill.style.width = `${pct}%`;
        lbl.textContent = text;
        pctEl.textContent = `${Math.round(pct)}%`;
      }
    }

    async function runPlayCountScan(scope) {
      if (state.pcScanning || state.loading) return;
      const opEpoch = getCacheEpoch();
      const opScope = state.activePlayerScope;
      const queue = buildPlayCountQueue(scope);
      if (!queue.length) {
        showToast('呢個範圍已經全部掃描完畢！');
        return;
      }
      state.pcScanning = true;
      state.pcAbort = false;
      state.pcError = '';
      state.pcProgressText = `準備讀取 ${queue.length} 首歌曲頁面...`;
      state.pcProgressPct = 0;
      renderResults();

      let done = 0;
      let succeeded = 0;
      let failed = 0;
      let fatalErr = null;
      let cursor = 0;
      let writeFailed = false;
      const concurrency = Math.min(2, queue.length);

      const worker = async () => {
        while (cursor < queue.length && !state.pcAbort && !fatalErr && isCurrentCacheEpoch(opEpoch) && state.activePlayerScope === opScope) {
          const item = queue[cursor++];
          try {
            const doc = await fetchPage(`/maimai-mobile/record/musicDetail/?idx=${encodeURIComponent(item.idx)}`);
            if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) break;
            const n = applyPlayCountsForIdx(item.idx, doc, item.recs);
            if (n > 0) {
              succeeded++;
            } else {
              failed++;
              console.warn('[B50 Private] playCount parsed 0 entries:', item.idx);
            }
          } catch (e) {
            if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) break;
            const msg = e?.message || String(e);
            if (/登入狀態已失效|HTTP 503/.test(msg)) {
              fatalErr = msg;
              break;
            }
            failed++;
            console.warn('[B50 Private] playCount fetch failed:', item.idx, msg);
          }
          done++;
          if (done % 10 === 0 && succeeded > 0 && isCurrentCacheEpoch(opEpoch) && state.activePlayerScope === opScope) {
            if (!savePlayCountsCache(opEpoch, opScope)) writeFailed = true;
          }
          setPcProgress(
            `讀取遊玩次數 ${done} / ${queue.length} 首${failed ? `（略過 ${failed}）` : ''}...`,
            (done / queue.length) * 100
          );
          if (cursor < queue.length && !state.pcAbort && !fatalErr && isCurrentCacheEpoch(opEpoch)) {
            await sleep(300 + Math.floor(Math.random() * 160));
          }
        }
      };

      try {
        await Promise.all(Array.from({ length: concurrency }, worker));
        if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) return;
        const finalSaved = succeeded > 0 ? savePlayCountsCache(opEpoch, opScope) : true;
        if (!finalSaved) writeFailed = true;
        if (fatalErr) {
          state.pcError = `掃描中止（${writeFailed ? '本地儲存寫入失敗' : '已儲存進度'}）：${fatalErr}`;
        } else if (state.pcAbort) {
          showToast(
            writeFailed
              ? `⚠️ 已暫停，但寫入 localStorage 失敗（${succeeded}/${queue.length} 首）`
              : `已暫停並儲存進度（${done}/${queue.length} 首）`
          );
        } else if (writeFailed) {
          state.pcError = `已讀取 ${succeeded} 首遊玩次數，但寫入 localStorage 失敗（可能空間已滿或受私密模式限制）。`;
          showToast('⚠️ 遊玩次數寫入 localStorage 失敗');
        } else {
          showToast(`完成！已讀取 ${succeeded} 首歌曲嘅遊玩次數`);
          if (failed > 0) state.pcError = `有 ${failed} 首歌曲頁面讀取失敗或未顯示次數（未標記為已完成），可再撳掃描補漏。`;
        }
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.pcScanning = false;
          state.pcAbort = false;
          state.pcProgressPct = 0;
          renderResults();
        }
      }
    }

    function openDetailModal(rec) {
      if (!rec) return;
      ensureModalMounted();
      state.detailRecord = rec;
      $detailBackdrop.classList.add('open');
      renderDetailModal();
    }

    function closeDetailModal() {
      state.detailRecord = null;
      if ($detailBackdrop) $detailBackdrop.classList.remove('open');
    }

    function closePosterPreview() {
      if (state.posterUrl) {
        try {
          URL.revokeObjectURL(state.posterUrl);
        } catch {}
      }
      state.posterUrl = '';
      state.posterBlob = null;
      state.posterOpen = false;
      if ($posterBackdrop) $posterBackdrop.classList.remove('open');
      if ($posterCard) $posterCard.innerHTML = '';
    }

    function openPosterPreview(blob, title, fileName, width, height) {
      if (state.posterUrl) {
        try {
          URL.revokeObjectURL(state.posterUrl);
        } catch {}
      }
      const url = URL.createObjectURL(blob);
      state.posterUrl = url;
      state.posterBlob = blob;
      state.posterTitle = title;
      state.posterFileName = fileName;
      state.posterOpen = true;
      const canShareFiles = (() => {
        try {
          if (!navigator.share || !navigator.canShare || typeof File === 'undefined') return false;
          return navigator.canShare({ files: [new File([blob], fileName, { type: 'image/png' })] });
        } catch {
          return false;
        }
      })();

      $posterCard.innerHTML = `
        <div class="poster-head">
          <div>
            <div style="font-size:15px;font-weight:900;color:#f8fafc">${esc(title)}</div>
            <div class="meta">${width} × ${height} px · ${(blob.size / 1024).toFixed(0)} KB · PNG</div>
          </div>
          <button type="button" class="btn" id="btn-poster-close">× 關閉</button>
        </div>
        <div class="poster-body">
          <img src="${esc(url)}" alt="${esc(title)}" />
        </div>
        <div class="poster-foot">
          <span class="meta" style="margin-right:auto">iPhone／iPad 提示：可撳「分享」存到相片，或者直接長按圖片儲存。</span>
          ${canShareFiles ? '<button type="button" class="btn btn-primary" id="btn-poster-share">📤 分享 / 存相簿</button>' : ''}
          <button type="button" class="btn ${canShareFiles ? '' : 'btn-primary'}" id="btn-poster-dl">⬇ 下載 PNG</button>
        </div>
      `;
      $posterBackdrop.classList.add('open');

      const $close = shadow.getElementById('btn-poster-close');
      if ($close) $close.onclick = () => closePosterPreview();
      const $dl = shadow.getElementById('btn-poster-dl');
      if ($dl) {
        $dl.onclick = () => {
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast('已觸發 PNG 下載（iOS 若無反應請長按圖片儲存）');
        };
      }
      const $share = shadow.getElementById('btn-poster-share');
      if ($share) {
        $share.onclick = async () => {
          try {
            const file = new File([blob], fileName, { type: 'image/png' });
            await navigator.share({ files: [file], title });
          } catch (err) {
            if (err && err.name !== 'AbortError') showToast('分享失敗，請直接長按圖片儲存');
          }
        };
      }
    }

    async function triggerB50PosterExport() {
      if (state.posterGenerating) return;
      if (state.identityStatus === 'needs_confirm' || state.identityStatus === 'unknown' || state.identityStatus === 'mismatch') {
        showToast('請先確認目前玩家身分');
        return;
      }
      const isFriendMode = state.mode === 'friend' && Boolean(state.selectedFriend);
      const d = isFriendMode ? state.friendRatingData : state.ratingData;
      if (!d || !d.newRecords) {
        showToast('請先擷取成績數據');
        return;
      }
      const opEpoch = getCacheEpoch();
      const coverSession = makeAppCoverSession(state.loadThirdPartyCovers, opEpoch);
      activeExportSession = coverSession;
      const activeProfile = isFriendMode
        ? { playerName: state.selectedFriend.name, officialRating: state.selectedFriend.officialRating }
        : state.profile;
      state.posterGenerating = true;
      const $btn = shadow.getElementById('btn-exp-b50-png');
      if ($btn) {
        $btn.disabled = true;
        $btn.textContent = '產生圖片中...';
      }
      try {
        const canvas = await generateB50PosterCanvas(
          d,
          activeProfile,
          state.region,
          state.gameVer,
          state.posterTheme,
          {
            activeSource: state.activeSource,
            dxrMeta: state.dxrMeta,
            getPlayCountFn: state.mode !== 'friend' ? getPlayCountEntry : null,
            allowThirdPartyCovers: state.loadThirdPartyCovers,
            coverSession,
          },
          (done, total) => {
            if ($btn && isCurrentCacheEpoch(opEpoch) && coverSession.canProceed()) {
              $btn.textContent = `載入封面 ${done}/${total}`;
            }
          }
        );
        if (!canvas || !isCurrentCacheEpoch(opEpoch) || !coverSession.canProceed()) return;
        const blob = await canvasToPngBlob(canvas);
        if (!isCurrentCacheEpoch(opEpoch) || !coverSession.canProceed()) return;
        const safeName = String(activeProfile?.playerName || 'player').replace(/[^\w\u4e00-\u9fff-]+/g, '_');
        const fileName = `maimai-b50-${safeName}-${new Date().toISOString().slice(0, 10)}.png`;
        openPosterPreview(blob, `${activeProfile?.playerName || 'Player'} 的 B50 分析圖`, fileName, canvas.width, canvas.height);
      } catch (err) {
        if (!isCurrentCacheEpoch(opEpoch) || !coverSession.canProceed()) return;
        console.error('[B50 Private] poster export error:', err);
        showToast(`圖片生成失敗：${err?.message || err}`);
      } finally {
        if (activeExportSession === coverSession) activeExportSession = null;
        if (isCurrentCacheEpoch(opEpoch) && coverSession.canProceed()) {
          state.posterGenerating = false;
          if ($btn) {
            $btn.disabled = false;
            $btn.textContent = '🖼️ 匯出 B50 圖';
          }
        }
      }
    }

    async function triggerLevelBoardExport(bucket) {
      if (state.posterGenerating) return;
      if (state.identityStatus === 'needs_confirm' || state.identityStatus === 'unknown' || state.identityStatus === 'mismatch') {
        showToast('請先確認目前玩家身分');
        return;
      }
      const isFriendMode = state.mode === 'friend' && Boolean(state.selectedFriend);
      const d = isFriendMode ? state.friendRatingData : state.ratingData;
      if (!d || !d.newRecords || !state.baseDb) {
        showToast('請先擷取成績並載入歌曲定數庫');
        return;
      }
      const opEpoch = getCacheEpoch();
      const coverSession = makeAppCoverSession(state.loadThirdPartyCovers, opEpoch);
      activeExportSession = coverSession;
      const activeProfile = isFriendMode
        ? { playerName: state.selectedFriend.name, officialRating: state.selectedFriend.officialRating }
        : state.profile;
      const allRecords = d.allRecords || d.newRecords.concat(d.oldRecords);
      const boardData = buildLevelBoardData(state.baseDb, allRecords, state.region, state.gameVer, bucket);
      state.posterGenerating = true;
      const $btn = shadow.getElementById('btn-exp-board-png');
      if ($btn) {
        $btn.disabled = true;
        $btn.textContent = '產生圖片中...';
      }
      try {
        const canvas = await generateLevelBoardCanvas(
          boardData,
          activeProfile,
          state.region,
          state.gameVer,
          state.posterTheme,
          state.activeSource,
          (done, total) => {
            if ($btn && isCurrentCacheEpoch(opEpoch) && coverSession.canProceed()) {
              $btn.textContent = `載入封面 ${done}/${total}`;
            }
          },
          { allowThirdPartyCovers: state.loadThirdPartyCovers, coverSession }
        );
        if (!canvas || !isCurrentCacheEpoch(opEpoch) || !coverSession.canProceed()) return;
        const blob = await canvasToPngBlob(canvas);
        if (!isCurrentCacheEpoch(opEpoch) || !coverSession.canProceed()) return;
        const fileName = `maimai-lv${String(bucket).replace('+', 'plus')}-${new Date().toISOString().slice(0, 10)}.png`;
        openPosterPreview(blob, `LEVEL ${bucket} 定數完成表`, fileName, canvas.width, canvas.height);
      } catch (err) {
        if (!isCurrentCacheEpoch(opEpoch) || !coverSession.canProceed()) return;
        console.error('[B50 Private] board export error:', err);
        showToast(`完成表生成失敗：${err?.message || err}`);
      } finally {
        if (activeExportSession === coverSession) activeExportSession = null;
        if (isCurrentCacheEpoch(opEpoch) && coverSession.canProceed()) {
          state.posterGenerating = false;
          if ($btn) {
            $btn.disabled = false;
            $btn.textContent = '🖼️ 匯出此等級圖';
          }
        }
      }
    }

    function openManualCopyModal(text, title = '無法自動複製 — 請手動全選複製') {
      if (!$posterCard || !$posterBackdrop) return;
      closePosterPreview();
      $posterCard.innerHTML = `
        <div class="poster-head">
          <div>
            <div style="font-size:15px;font-weight:900;color:#f8fafc">${esc(title)}</div>
            <div class="meta">iOS Safari 限制自動複製時，可長按或撳「全選文字」後再按拷貝。</div>
          </div>
          <button type="button" class="btn" id="btn-copy-modal-close">× 關閉</button>
        </div>
        <div style="padding:12px 14px">
          <textarea class="copy-fallback-ta" id="txt-copy-fallback" readonly>${esc(text)}</textarea>
        </div>
        <div class="poster-foot">
          <button type="button" class="btn btn-primary" id="btn-copy-select-all">全選文字</button>
          <button type="button" class="btn" id="btn-copy-modal-close-2">關閉</button>
        </div>
      `;
      state.posterOpen = true;
      $posterBackdrop.classList.add('open');
      const $ta = shadow.getElementById('txt-copy-fallback');
      const selectAll = () => {
        if (!$ta) return;
        try {
          $ta.focus({ preventScroll: true });
        } catch {
          $ta.focus();
        }
        $ta.select();
        if (typeof $ta.setSelectionRange === 'function') {
          try {
            $ta.setSelectionRange(0, text.length);
          } catch {}
        }
      };
      selectAll();
      const $c1 = shadow.getElementById('btn-copy-modal-close');
      const $c2 = shadow.getElementById('btn-copy-modal-close-2');
      if ($c1) $c1.onclick = closePosterPreview;
      if ($c2) $c2.onclick = closePosterPreview;
      const $sel = shadow.getElementById('btn-copy-select-all');
      if ($sel) $sel.onclick = () => { selectAll(); showToast('已全選文字，請長按拷貝'); };
    }

    function renderDetailModal() {
      const r = state.detailRecord;
      if (!r || !$detailCard) return;
      const color = DIFF_COLORS[r.difficulty] || '#a855f7';
      const meta = extractSheetMeta(state.dxrMeta, r);
      const aliases = extractAliasesForSong(state.dxrMeta, r.songName);
      const href = getArcadeSongLink(r.songName, r.chartType, r.difficulty);
      const coverRec = r.coverUrls
        ? r
        : { coverUrls: getCoverUrls(r, state.baseDb?.getSongProperties(r.songName, r.genre, r.chartType)) };
      const cu = getEffectiveCoverUrls(coverRec.coverUrls || {});
      const coverHtml = cu.primary
        ? `<div class="detail-cover"><img class="cover-img" src="${esc(cu.primary)}"${cu.fallback ? ` data-fb1="${esc(cu.fallback)}"` : ''}${cu.fallback2 ? ` data-fb2="${esc(cu.fallback2)}"` : ''} alt="" crossorigin="anonymous" referrerpolicy="no-referrer" /><span class="cover-ph" style="display:none;color:${color}">♪</span></div>`
        : `<div class="detail-cover"><span class="cover-ph" style="color:${color}">♪</span></div>`;

      const hasScore = typeof r.achievement === 'number' && r.achievement > 0;
      const dxInfo = r.dxscore && r.dxscore.max > 0 ? r.dxscore : null;
      const dxStars = dxInfo ? getDxStars(dxInfo.ratio) : 0;

      let noteSectionHtml = '';
      if (meta && meta.total > 0) {
        const baseUnits = meta.tap + meta.touch + meta.hold * 2 + meta.slide * 3 + meta.brk * 5;
        const tapGreatLoss = baseUnits > 0 ? (20 / baseUnits).toFixed(4) : null;
        const brkBonusEach = meta.brk > 0 ? (1 / meta.brk).toFixed(4) : null;
        noteSectionHtml = `<div style="margin-top:12px">
          <div style="font-size:12px;font-weight:800;color:#cbd5e1">物量分布（Note Counts）</div>
          <div class="note-grid">
            <div class="note-cell"><div class="note-cell-k">TAP</div><div class="note-cell-v">${meta.tap}</div></div>
            <div class="note-cell"><div class="note-cell-k">HOLD</div><div class="note-cell-v">${meta.hold}</div></div>
            <div class="note-cell"><div class="note-cell-k">SLIDE</div><div class="note-cell-v">${meta.slide}</div></div>
            <div class="note-cell"><div class="note-cell-k">TOUCH</div><div class="note-cell-v">${meta.touch}</div></div>
            <div class="note-cell"><div class="note-cell-k" style="color:#fbbf24">BREAK</div><div class="note-cell-v" style="color:#fde68a">${meta.brk}</div></div>
            <div class="note-cell"><div class="note-cell-k" style="color:#7dd3fc">TOTAL</div><div class="note-cell-v" style="color:#7dd3fc">${meta.total}</div></div>
          </div>
          ${tapGreatLoss && brkBonusEach ? `<div style="font-size:11px;color:#94a3b8;margin-top:6px">參考換算：1 Tap Great ≈ -${tapGreatLoss}% · 每顆 Break 額外絕讚池 ≈ ${brkBonusEach}%</div>` : ''}
        </div>`;
      }

      let tagsHtml = '';
      if (meta && meta.tags.length) {
        tagsHtml = `<div style="margin-top:12px">
          <div style="font-size:12px;font-weight:800;color:#cbd5e1">譜面配置標籤</div>
          ${meta.tags
            .map(
              (t) => `<div class="tag-detail-item" style="--tag-color:${esc(t.color)}">
                <div style="font-weight:800;color:${esc(t.color)}">${esc(t.name)} <span style="font-size:10px;color:#94a3b8;font-weight:600">(${esc(t.groupName)})</span></div>
                ${t.desc ? `<div style="color:#cbd5e1;font-size:11.5px;margin-top:2px;line-height:1.45">${formatTagDescHtml(t.desc)}</div>` : ''}
              </div>`
            )
            .join('')}
        </div>`;
      }

      const aliasesHtml = aliases.length
        ? `<div style="margin-top:12px">
            <div style="font-size:12px;font-weight:800;color:#cbd5e1;margin-bottom:4px">社群別名（搜尋欄可以直接打）</div>
            <div>${aliases.slice(0, 24).map((a) => `<span class="alias-chip">${esc(a)}</span>`).join('')}${aliases.length > 24 ? `<span class="meta"> +${aliases.length - 24}</span>` : ''}</div>
          </div>`
        : '';

      const loadPromptHtml = !state.dxrMeta
        ? `<div class="alert alert-warn" style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <span>${state.dxrMetaLoading ? '正在下載 DXRating 標籤與物量資料...' : state.dxrMetaError ? esc(state.dxrMetaError) : '尚未載入 DXRating 配置標籤、別名與物量。'}</span>
            <button type="button" class="btn btn-primary" id="btn-detail-load-meta" ${state.dxrMetaLoading ? 'disabled' : ''}>${state.dxrMetaLoading ? '載入中...' : '載入進階數據'}</button>
          </div>`
        : !meta
          ? `<div class="meta" style="margin-top:12px">DXRating 暫未收錄呢張譜面嘅物量或標籤資料。</div>`
          : '';

      $detailCard.innerHTML = `
        <div class="detail-head">
          ${coverHtml}
          <div style="flex:1;min-width:0">
            <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
              <div class="detail-title">${esc(r.songName)}</div>
              <button type="button" class="btn btn-close" id="btn-detail-close" title="關閉 (Esc)">×</button>
            </div>
            <div class="badges" style="justify-content:flex-start;margin-top:6px">
              <span class="badge ${r.chartType === ChartType.DX ? 'badge-dx' : 'badge-std'}">${esc(getChartTypeName(r.chartType))}</span>
              <span class="badge badge-diff" style="--diff-color:${color}">${esc(DIFF_SHORT[r.difficulty])}</span>
              ${r.fcap ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}">${esc(r.fcap)}</span>` : ''}
              ${r.sync ? `<span class="badge badge-reg">${esc(r.sync)}</span>` : ''}
              <span class="badge" style="background:#1e293b;color:#cbd5e1;border:1px solid #334155">${r.version >= 0 || r.debut >= 0 ? esc(getVersionName(r.version >= 0 ? r.version : r.debut)) : '版本未知'}</span>
            </div>
            <div class="meta" style="margin-top:5px">定數 <b style="color:#f8fafc">${Number(r.level || 0).toFixed(1)}${r.isEstimated ? '~ (估算)' : ''}</b>${r.intRating !== undefined ? ` · R 值 <b style="color:#7dd3fc">${r.intRating}${r.apBonus ? ' (+1AP)' : ''}</b>` : ''}</div>
          </div>
        </div>

        ${hasScore ? `<div class="detail-meta-grid">
          <div class="detail-box"><div class="detail-box-label">達成率</div><div class="detail-box-val">${r.achievement.toFixed(4)}% <span style="font-size:11px;color:#94a3b8">${esc(r.rankTitle || getRankByAchv(r.achievement).title)}</span></div></div>
          <div class="detail-box"><div class="detail-box-label">DX Score</div><div class="detail-box-val">${dxInfo ? `${dxInfo.player}/${dxInfo.max}` : '未記錄'}</div></div>
          <div class="detail-box"><div class="detail-box-label">DX 星星</div><div class="detail-box-val">${dxInfo ? `✦${dxStars} (${(dxInfo.ratio * 100).toFixed(1)}%)` : '-'}</div></div>
        </div>` : `<div class="alert alert-warn" style="margin-top:10px">尚未遊玩呢張譜面。</div>`}

        ${(() => {
          const pcEntry = getPlayCountEntry(r);
          if (pcEntry) {
            return `<div class="detail-meta-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <div class="detail-box"><div class="detail-box-label">遊玩次數</div><div class="detail-box-val" style="color:#7dd3fc">${pcEntry[0]} 次</div></div>
              <div class="detail-box"><div class="detail-box-label">最後遊玩</div><div class="detail-box-val">${esc(pcEntry[1] || '-')}</div></div>
            </div>`;
          }
          if (r.idx && state.mode !== 'friend') {
            return `<div style="margin-top:8px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:#1e293b;border:1px solid rgba(148,163,184,0.16);border-radius:9px;padding:7px 10px">
              <span class="meta">尚未讀取此譜面嘅遊玩次數</span>
              <button type="button" class="btn" id="btn-detail-load-pc" ${state.pcSingleLoading ? 'disabled' : ''}>${state.pcSingleLoading ? '讀取中...' : '🎯 讀取次數'}</button>
            </div>`;
          }
          return '';
        })()}

        ${meta ? `<div class="detail-meta-grid">
          <div class="detail-box"><div class="detail-box-label">BPM</div><div class="detail-box-val">${meta.bpm || '-'}</div></div>
          <div class="detail-box"><div class="detail-box-label">發售 / 上架日</div><div class="detail-box-val">${esc(meta.releaseDate || '-')}</div></div>
          <div class="detail-box"><div class="detail-box-label">譜師</div><div class="detail-box-val">${esc(meta.designer || '-')}</div></div>
        </div>` : ''}

        ${noteSectionHtml}
        ${tagsHtml}
        ${aliasesHtml}
        ${loadPromptHtml}

        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap">
          <a class="btn btn-primary" href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none">去 arcade-songs 查看 ↗</a>
          <button type="button" class="btn" id="btn-detail-close-2">關閉</button>
        </div>
      `;

      const c1 = shadow.getElementById('btn-detail-close');
      const c2 = shadow.getElementById('btn-detail-close-2');
      if (c1) c1.onclick = closeDetailModal;
      if (c2) c2.onclick = closeDetailModal;
      const lm = shadow.getElementById('btn-detail-load-meta');
      if (lm) lm.onclick = () => ensureDxrMeta(false);
      const lpc = shadow.getElementById('btn-detail-load-pc');
      if (lpc) lpc.onclick = () => fetchSinglePlayCount(r);
    }

    function setProgress(text, pct) {
      state.progressText = text;
      state.progressPct = pct;
      if (!modalMounted) return;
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

    async function runFriendFetch(friend, force = false) {
      if (!friend || !friend.idx || state.loading) return;
      ensureModalMounted();
      const opEpoch = getCacheEpoch();
      state.open = true;
      applyModalViewport();
      $backdrop.classList.add('open');
      state.mode = 'friend';
      state.selectedFriend = friend;
      state.tab = 'b50';
      state.navScreen = 'page';
      state.navAnim = 'page-in';
      state.error = '';
      state.notice = '';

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
        const detectedVer = await detectGameVersion(document);
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.region = region;
        state.gameVer = detectedVer;

        const dbInfo = await loadSongDatabase(
          detectedVer,
          region,
          (msg) => setProgress(msg, 18),
          {
            preferredSource: state.dbSource,
            forceRefresh: false,
            shouldPersist: () => isCurrentCacheEpoch(opEpoch),
            onMetaExtracted: (meta) => onDxrMetaExtracted(meta, opEpoch),
          }
        );
        if (!isCurrentCacheEpoch(opEpoch)) return;
        applyDbMeta(dbInfo);

        const visited = new Set();
        let all = [];
        for (let i = 0; i < FRIEND_SCORE_URLS.length; i++) {
          const [diff, url] = FRIEND_SCORE_URLS[i];
          setProgress(`擷取好友 ${friend.name} · ${DIFF_TEXT[diff]} (${i + 1}/5)...`, 25 + i * 14);
          await sleep(FETCH_DELAY_MS + 60);
          if (!isCurrentCacheEpoch(opEpoch)) return;
          all = all.concat(
            await fetchFriendDifficultyScores(friend.idx, diff, url, detectedVer, visited)
          );
          if (!isCurrentCacheEpoch(opEpoch)) return;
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
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.error = e.message || String(e);
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.loading = false;
          state.progressPct = 0;
          render();
        }
      }
    }

    // -----------------------------------------------------------------------
    // 方案 A：智慧更新（預設 1 頁 record/ 差量同步 + 公式 Rating 數學一致性校驗；
    // 只有在超過 50 場斷層、0 筆紀錄、Rating 唔吻合或強制全量時才抓完整難度頁）
    // -----------------------------------------------------------------------
    async function runFullFetch({ forceFull = false, allowPartialOverride = false } = {}) {
      if (state.loading) return;
      ensureModalMounted();
      const opEpoch = getCacheEpoch();
      state.loading = true;
      state.error = '';
      state.notice = '';
      if (!allowPartialOverride) state.pendingPartialSync = null;
      render();

      try {
        setProgress('偵測遊戲版本與區服...', 10);
        const region = getRegionFromOrigin();
        const [detectedVer, dbInfo] = await Promise.all([
          detectGameVersion(document),
          loadSongDatabase(
            state.gameVer || LATEST_DB_VERSION,
            region,
            (msg) => setProgress(msg, 18),
            {
              preferredSource: state.dbSource,
              forceRefresh: false,
              shouldPersist: () => isCurrentCacheEpoch(opEpoch),
              onMetaExtracted: (meta) => onDxrMetaExtracted(meta, opEpoch),
            }
          ),
        ]);
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.region = region;
        state.gameVer = detectedVer;

        // 若偵測到嘅版本同剛載入嘅 db 不一致（例如舊版歷史切換），再精準重載
        let activeDbInfo = dbInfo;
        if (dbInfo.db.gameVer !== detectedVer || dbInfo.db.region !== region) {
          activeDbInfo = await loadSongDatabase(
            detectedVer,
            region,
            (msg) => setProgress(msg, 22),
            {
              preferredSource: state.dbSource,
              forceRefresh: false,
              shouldPersist: () => isCurrentCacheEpoch(opEpoch),
              onMetaExtracted: (meta) => onDxrMetaExtracted(meta, opEpoch),
            }
          );
          if (!isCurrentCacheEpoch(opEpoch)) return;
        }
        applyDbMeta(activeDbInfo);
        const db = activeDbInfo.db;

        // 寫入前一律向 /maimai-mobile/home/ 重新核實目前伺服器登入帳號，防止舊分頁或不明身分污染舊玩家資料
        setProgress('核實目前登入玩家身分...', 24);
        const domProfile = extractProfileFromDoc(document, path);
        const homeDoc = await fetchPage(HOME_PATH);
        if (!isCurrentCacheEpoch(opEpoch)) return;
        const homeProfile = extractProfileFromDoc(homeDoc, HOME_PATH);
        if (!homeProfile.playerName) {
          state.identityStatus = 'unknown';
          state.identityWarning = '未能從首頁核實目前登入玩家身分，已停止自動讀寫以避免混用帳號資料。';
          resetPlayerScopedState();
          state.activePlayerScope = null;
          updateFab();
          throw new Error('未能核實目前登入玩家身分（首頁未讀到玩家名稱），已停止自動讀寫以避免混帳。');
        }
        if (domProfile.playerName && homeProfile.playerName !== domProfile.playerName) {
          state.identityStatus = 'mismatch';
          state.identityWarning = `偵測到登入帳號已變更（舊分頁：${domProfile.playerName} → 首頁目前登入：${homeProfile.playerName}），已停止自動合併並保留舊帳號資料，請重新整理頁面後再同步。`;
          resetPlayerScopedState();
          state.activePlayerScope = null;
          updateFab();
          throw new Error(state.identityWarning);
        }
        const profile = {
          playerName: homeProfile.playerName,
          officialRating: homeProfile.officialRating ?? domProfile.officialRating,
        };

        // 帳號身分切換與命名空間隔離（必須喺差量同步前完成）
        const scopeRes = resolveActivePlayerScope(profile, region);
        if (!scopeRes.hasIdentity || !scopeRes.scopeId) {
          throw new Error('無法確認玩家命名空間，已停止同步以避免混帳。');
        }
        if (scopeRes.needsConfirm) {
          throw new Error(state.identityWarning || '偵測到同名玩家且公式 Rating 落差極大，請先確認是否本人或建立獨立本機檔案。');
        }
        const opScope = scopeRes.scopeId;
        const nextProfile = {
          playerName: profile.playerName || state.profile.playerName,
          officialRating: profile.officialRating !== null ? profile.officialRating : state.profile.officialRating,
        };

        const oldRecordsSnapshot = state.rawRecords.slice();
        const existingGapFlag = Boolean(state.playlogGapDetected);

        // 嘗試 1 頁差量同步（僅喺同帳號已有基準成績、非強制全量、未有未解斷層時啟用）
        const canTryDelta =
          !forceFull &&
          !scopeRes.switched &&
          !existingGapFlag &&
          oldRecordsSnapshot.length >= 20;
        let preloadedPlaylogDoc = path === PLAY_HISTORY_PATH ? document : null;
        let latestPlaylogs = [];
        let recentPlayFetchFailed = false;

        if (canTryDelta) {
          setProgress('高速差量同步最近遊玩紀錄（1 頁）...', 42);
          try {
            const plDoc = preloadedPlaylogDoc || (await fetchPage(PLAY_HISTORY_PATH));
            if (!isCurrentCacheEpoch(opEpoch)) return;
            preloadedPlaylogDoc = plDoc;
            latestPlaylogs = parsePlaylogRowsFromDoc(plDoc, detectedVer);
            // 克隆 playCounts，避免驗證失敗或寫入失敗時污染原本狀態
            const pcClone = {
              byKey: { ...(state.playCounts.byKey || {}) },
              byIdx: { ...(state.playCounts.byIdx || {}) },
              keyTs: { ...(state.playCounts.keyTs || {}) },
            };
            const merged = mergePlaylogsIntoState({
              existingRecords: oldRecordsSnapshot,
              existingTimestamp: state.timestamp || 0,
              playlogs: latestPlaylogs,
              lastCursor: state.playlogCursor,
              playCounts: pcClone,
            });
            const candidateData = analyzeRating(
              db,
              merged.records,
              region,
              detectedVer,
              state.overridesText
            );
            const check = verifyDeltaConsistency({
              ratingData: candidateData,
              officialRating: nextProfile.officialRating,
              hasPlaylogGap: merged.hasPlaylogGap || existingGapFlag,
              isFallbackVer: activeDbInfo.isFallbackVer,
              playlogCount: latestPlaylogs.length,
            });

            if (check.ok) {
              if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) return;
              const nextTs = Date.now();
              if (merged.newPlayCountEvents > 0) {
                for (const [k, tuple] of Object.entries(pcClone.byKey)) {
                  const prev = state.playCounts.byKey[k];
                  if (!prev || prev[0] !== tuple[0] || prev[1] !== tuple[1]) {
                    pcClone.keyTs[k] = nextTs;
                  }
                }
              }
              // 先提交主成績快照；失敗時絕唔更新記憶體摘要、boot_meta_v2 或游標
              const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
                records: merged.records,
                profile: nextProfile,
                timestamp: nextTs,
                playlogCursor: merged.nextCursor,
                region,
                gameVer: detectedVer,
                ratingData: candidateData,
              });
              if (!isCurrentCacheEpoch(opEpoch)) return;
              if (!scoreSave.ok) {
                state.error = '差量同步已完成，但寫入 localStorage 失敗（可能空間已滿或受私密模式限制），已保留原有快取與摘要。';
                showToast('⚠️ localStorage 寫入失敗');
                return;
              }
              const pcSaveOk = merged.newPlayCountEvents > 0 ? savePlayCountsCache(opEpoch, opScope, pcClone) : true;
              state.mode = 'self';
              state.profile = nextProfile;
              state.rawRecords = merged.records;
              state.playlogCursor = merged.nextCursor;
              state.timestamp = nextTs;
              state.ratingData = candidateData;
              if (merged.newPlayCountEvents > 0 && pcSaveOk) {
                state.playCounts = pcClone;
              }
              if (state.showPageConstants) {
                replacePageLevelsWithConstants(db, detectedVer);
              }
              updateFab();
              prewarmB50CoversIdle(state.ratingData, {
                allowThirdParty: state.loadThirdPartyCovers,
                isThirdPartyAllowed: () => Boolean(state.loadThirdPartyCovers),
                isGlobalEpochValid: () => isCurrentCacheEpoch(opEpoch),
              });
              if (!pcSaveOk) {
                state.error = '成績已同步，但遊玩次數寫入 localStorage 失敗（可能空間已滿或受私密模式限制）。';
                showToast('⚠️ 遊玩次數寫入失敗');
                return;
              }
              const detailMsg = merged.changed
                ? `更新 ${merged.updatedScoreCount} 筆紀錄、新增 ${merged.newSongCount} 首新曲${merged.newPlayCountEvents ? `，遊玩次數 +${merged.newPlayCountEvents}` : ''}`
                : '成績已是最新，無需重抓全曲庫';
              state.notice = `⚡ 差量同步完成（僅讀 1 頁，解析 ${latestPlaylogs.length} 筆）：${detailMsg}。`;
              return;
            }
            if (merged.hasPlaylogGap) {
              persistPlaylogGapFlag(true, opEpoch, opScope);
            }
            setProgress(`${check.reason}...`, 48);
          } catch (e) {
            if (!isCurrentCacheEpoch(opEpoch)) return;
            console.warn('[B50 Private] delta sync fallback to full:', e);
          }
        }

        // 全量擷取（首次冷啟動／斷層超過 50 場／0 筆解析／公式 Rating 校驗有差異／手動全量重抓）
        const visited = new Set();
        const backfillMap = new Map();
        let all = [];

        setProgress('擷取最近遊玩紀錄（New Record）...', 28);
        try {
          const { records: recents, playlogs } = await fetchRecentPlays(
            detectedVer,
            visited,
            preloadedPlaylogDoc
          );
          if (!isCurrentCacheEpoch(opEpoch)) return;
          if (playlogs.length) latestPlaylogs = playlogs;
          for (const r of recents) {
            backfillMap.set(getRecordKey(r), r);
          }
          all = all.concat(recents);
        } catch (e) {
          if (!isCurrentCacheEpoch(opEpoch)) return;
          recentPlayFetchFailed = true;
          console.warn('[B50 Private] recent plays failed:', e);
        }

        for (let i = 0; i < SELF_SCORE_URLS.length; i++) {
          const [diff, url] = SELF_SCORE_URLS[i];
          setProgress(`擷取 ${DIFF_TEXT[diff]} 成績 (${i + 1}/5)...`, 35 + i * 11);
          await sleep(FETCH_DELAY_MS);
          if (!isCurrentCacheEpoch(opEpoch)) return;
          const curDoc =
            path.startsWith('/maimai-mobile/record/musicGenre/search/') &&
            new URLSearchParams(location.search).get('genre') === '99' &&
            new URLSearchParams(location.search).get('diff') === String(diff)
              ? document
              : null;
          // 任何一個難度頁失敗或結構無效，立即中止並保留完整舊成績
          const diffRecs = await fetchDifficultyScores(diff, url, detectedVer, visited, backfillMap, curDoc);
          if (!isCurrentCacheEpoch(opEpoch)) return;
          all = all.concat(diffRecs);
        }

        let ratingTargetFailed = false;
        setProgress('補漏擷取 Rating 對象曲清單...', 92);
        await sleep(FETCH_DELAY_MS);
        if (!isCurrentCacheEpoch(opEpoch)) return;
        try {
          const rtDoc = path === RATING_TARGET_PATH ? document : null;
          const rtRecs = await fetchRatingTargetFallback(detectedVer, visited, backfillMap, rtDoc);
          if (!isCurrentCacheEpoch(opEpoch)) return;
          all = all.concat(rtRecs);
        } catch (e) {
          if (!isCurrentCacheEpoch(opEpoch)) return;
          ratingTargetFailed = true;
          console.warn('[B50 Private] ratingTargetMusic failed:', e);
        }

        if (!all.length) {
          throw new Error('擷取唔到任何成績，請確認你已經登入 maimai DX NET 並且帳號有遊玩紀錄。');
        }

        setProgress('校驗完整性並計算 B50...', 96);
        const candidateRatingData = analyzeRating(db, all, region, detectedVer, state.overridesText);

        // 防止有效頁面結構但回傳殘缺內容（例如 MASTER 35 → 1）覆蓋完整舊快照
        const syncCheck = validateFullSyncSnapshot({
          oldRecords: oldRecordsSnapshot,
          newRecords: all,
          officialRating: nextProfile.officialRating,
          newRatingTotal: candidateRatingData.total,
          recentPlayFetchFailed,
          ratingTargetFailed,
        });
        if (!syncCheck.ok && !allowPartialOverride) {
          state.pendingPartialSync = syncCheck;
          throw new Error(syncCheck.reason);
        }

        if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) return;

        // 構造候選游標與時間戳；先提交主成績快照，成功後先更新衍生狀態／boot_meta_v2 及解除斷層標記
        const nextTs = Date.now();
        const nextCursor = latestPlaylogs.length
          ? mergePlaylogsIntoState({
              existingRecords: all,
              existingTimestamp: nextTs,
              playlogs: latestPlaylogs,
              lastCursor: null,
              playCounts: null,
            }).nextCursor
          : null;

        setProgress('儲存本地快照...', 98);
        const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
          records: all,
          profile: nextProfile,
          timestamp: nextTs,
          playlogCursor: nextCursor,
          region,
          gameVer: detectedVer,
          ratingData: candidateRatingData,
        });
        if (!isCurrentCacheEpoch(opEpoch)) return;
        if (!scoreSave.ok) {
          state.error = `已擷取 ${all.length} 張譜面成績，但寫入 localStorage 失敗（可能空間已滿或受私密模式限制），已保留原有快取、摘要與補掃狀態。`;
          showToast('⚠️ localStorage 寫入失敗');
          return;
        }

        state.pendingPartialSync = null;
        state.mode = 'self';
        state.profile = nextProfile;
        state.rawRecords = all;
        state.playlogCursor = nextCursor;
        state.timestamp = nextTs;
        state.ratingData = candidateRatingData;
        persistPlaylogGapFlag(false, opEpoch, opScope);
        if (state.showPageConstants) {
          replacePageLevelsWithConstants(db, detectedVer);
        }
        updateFab();
        prewarmB50CoversIdle(state.ratingData, {
          allowThirdParty: state.loadThirdPartyCovers,
          isThirdPartyAllowed: () => Boolean(state.loadThirdPartyCovers),
          isGlobalEpochValid: () => isCurrentCacheEpoch(opEpoch),
        });

        const warns = [];
        if (recentPlayFetchFailed) warns.push('最近遊玩頁讀取失敗');
        else if (!latestPlaylogs.length) warns.push('最近遊玩頁解析出 0 筆（暫停差量游標）');
        if (ratingTargetFailed) warns.push('Rating 對象曲補漏失敗');
        if (allowPartialOverride) warns.push('已依你確認覆蓋較少結果');
        state.notice = warns.length
          ? `已完整同步 ${all.length} 張譜面成績（備註：${warns.join('、')}）。`
          : `已完整同步 ${all.length} 張譜面成績，下次按更新將自動採用 1 頁高速差量模式。`;
      } catch (e) {
        if (!isCurrentCacheEpoch(opEpoch)) return;
        state.error = e.message || String(e);
      } finally {
        if (isCurrentCacheEpoch(opEpoch)) {
          state.loading = false;
          state.progressPct = 0;
          if (modalMounted) render();
        }
      }
    }

    // -----------------------------------------------------------------------
    // 方案 A：瀏覽 maimai-NET 各頁時嘅零請求被動順手擷取（Passive Capture）
    // -----------------------------------------------------------------------
    function runPassiveCaptureFromCurrentDom() {
      if (passiveCapturedOnce) return;
      passiveCapturedOnce = true;
      const opEpoch = getCacheEpoch();

      // 1. 順手記下版本號（若有 select[name=version]）
      const domVer = readVersionFromDoc(document);
      if (domVer !== null) {
        saveCachedWithTTL('game_ver', domVer, undefined, opEpoch);
        state.gameVer = domVer;
        trySaveBootMeta({ gameVer: domVer }, opEpoch);
      }

      const isRecordPage = path === PLAY_HISTORY_PATH;
      const isMusicDetailPage = path.startsWith('/maimai-mobile/record/musicDetail/');
      const isGenreListPage = path.startsWith('/maimai-mobile/record/musicGenre/search/');
      const isHomeOrProfile = path === HOME_PATH || path === RATING_TARGET_PATH;
      if (!isRecordPage && !isMusicDetailPage && !isGenreListPage && !isHomeOrProfile) {
        return;
      }

      const domProfile = extractProfileFromDoc(document, path);
      const scopeRes = hydrateScoresCache(domProfile);
      // 頁面 DOM 無玩家身分或需同名確認時，拒絕任何被動寫入，避免切換帳號後污染另一位玩家快取
      if (!scopeRes.hasIdentity || !scopeRes.scopeId || scopeRes.needsConfirm) {
        return;
      }
      const opScope = scopeRes.scopeId;

      // 2. 構造候選個人資料（寫入成功前不提前污染 state.profile）
      const nextProfile = { ...state.profile };
      let profileChanged = false;
      if (domProfile.playerName && domProfile.playerName !== nextProfile.playerName) {
        nextProfile.playerName = domProfile.playerName;
        profileChanged = true;
      }
      if (
        typeof domProfile.officialRating === 'number' &&
        domProfile.officialRating !== nextProfile.officialRating
      ) {
        nextProfile.officialRating = domProfile.officialRating;
        profileChanged = true;
      }

      // 3. 在 /maimai-mobile/record/：零請求自動合併最新遊玩成績與遊玩次數
      if (isRecordPage && state.rawRecords.length > 0) {
        const logs = parsePlaylogRowsFromDoc(document, state.gameVer);
        if (logs.length) {
          const pcClone = {
            byKey: { ...(state.playCounts.byKey || {}) },
            byIdx: { ...(state.playCounts.byIdx || {}) },
            keyTs: { ...(state.playCounts.keyTs || {}) },
          };
          const merged = mergePlaylogsIntoState({
            existingRecords: state.rawRecords,
            existingTimestamp: state.timestamp || 0,
            playlogs: logs,
            lastCursor: state.playlogCursor,
            playCounts: pcClone,
          });

          if (merged.hasPlaylogGap) {
            // 偵測到斷層：絕唔提前推進 playlogCursor / timestamp，並暫停遊玩次數累加（避免重開同頁重複計數）
            persistPlaylogGapFlag(true, opEpoch, opScope);
            if (merged.changed || profileChanged) {
              const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
                records: merged.records,
                profile: nextProfile,
                timestamp: state.timestamp,
                playlogCursor: state.playlogCursor,
                region: state.region,
                gameVer: state.gameVer,
                ratingData: state.ratingData,
              });
              if (!scoreSave.ok) {
                showToast('⚠️ 偵測到斷層且 localStorage 寫入失敗，請按全量重抓');
                return;
              }
              state.rawRecords = merged.records;
              state.profile = nextProfile;
            }
            showToast('⚠️ 偵測到超過 50 場未同步斷層，已暫停計數與推進游標，請按「全量重抓」');
            return;
          }

          if (merged.changed || profileChanged) {
            const nextTs = merged.changed ? Date.now() : state.timestamp;
            const nextRatingData =
              state.baseDb
                ? analyzeRating(
                    state.baseDb,
                    merged.records,
                    state.region,
                    state.gameVer,
                    state.overridesText
                  )
                : state.ratingData;
            if (merged.newPlayCountEvents > 0) {
              const now = Date.now();
              for (const [k, tuple] of Object.entries(pcClone.byKey)) {
                const prev = state.playCounts.byKey[k];
                if (!prev || prev[0] !== tuple[0] || prev[1] !== tuple[1]) pcClone.keyTs[k] = now;
              }
            }
            const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
              records: merged.records,
              profile: nextProfile,
              timestamp: nextTs,
              playlogCursor: merged.nextCursor,
              region: state.region,
              gameVer: state.gameVer,
              ratingData: nextRatingData,
            });
            if (!scoreSave.ok) {
              showToast('⚠️ 自動同步寫入 localStorage 失敗（已保留舊快取）');
              return;
            }
            const pcOk = merged.newPlayCountEvents > 0 ? savePlayCountsCache(opEpoch, opScope, pcClone) : true;
            state.rawRecords = merged.records;
            state.profile = nextProfile;
            state.playlogCursor = merged.nextCursor;
            state.timestamp = nextTs;
            state.ratingData = nextRatingData;
            if (merged.newPlayCountEvents > 0 && pcOk) state.playCounts = pcClone;
            if (state.baseDb) updateFab();
            if (!pcOk) {
              showToast('⚠️ 成績已同步，但遊玩次數寫入 localStorage 失敗');
              return;
            }
            if (merged.updatedScoreCount > 0 || merged.newSongCount > 0) {
              showToast(`⚡ 已自動同步 ${merged.updatedScoreCount + merged.newSongCount} 筆最新成績`);
            }
          }
        }
        return;
      }

      // 4. 在 /maimai-mobile/record/musicDetail/?idx=...：零請求自動寫入該曲全難度 PLAY COUNT
      if (isMusicDetailPage) {
        const idx = new URLSearchParams(location.search).get('idx');
        const ident = extractMusicDetailIdentity(document);
        if (idx && ident) {
          const n = applyPlayCountsForIdx(idx, document, [ident]);
          if (n > 0) {
            if (!savePlayCountsCache(opEpoch, opScope)) {
              showToast('⚠️ 遊玩次數寫入 localStorage 失敗');
            }
          }
        }
        return;
      }

      // 5. 在 /maimai-mobile/record/musicGenre/search/：零請求順手補齊該難度 idx / sync / dxscore
      if (isGenreListPage && state.rawRecords.length > 0) {
        const diffParam = parseInt(new URLSearchParams(location.search).get('diff') || '', 10);
        if (!Number.isNaN(diffParam) && diffParam >= 0 && diffParam <= 4) {
          const pageRecs = parseDifficultyScoresFromDoc(document, diffParam, state.gameVer);
          if (pageRecs.length) {
            const merged = mergeScorePageIntoRecords(state.rawRecords, pageRecs);
            if (merged.changedCount > 0) {
              const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
                records: merged.records,
                profile: nextProfile,
                timestamp: state.timestamp,
                playlogCursor: state.playlogCursor,
                region: state.region,
                gameVer: state.gameVer,
                ratingData: state.ratingData,
              });
              if (!scoreSave.ok) {
                showToast('⚠️ 成績補齊寫入 localStorage 失敗');
                return;
              }
              state.rawRecords = merged.records;
              state.profile = nextProfile;
            }
          }
        }
        return;
      }

      // 6. 在 ratingTargetMusic 或首頁若有個人資料變動，更新本地快照
      if (profileChanged && state.rawRecords.length > 0) {
        const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
          records: state.rawRecords,
          profile: nextProfile,
          timestamp: state.timestamp,
          playlogCursor: state.playlogCursor,
          region: state.region,
          gameVer: state.gameVer,
          ratingData: state.ratingData,
        });
        if (!scoreSave.ok) showToast('⚠️ 玩家資料寫入 localStorage 失敗');
        else state.profile = nextProfile;
      }
      if (path === RATING_TARGET_PATH && state.rawRecords.length > 0) {
        // ratingTargetMusic 頁只讀現有 DOM 做無請求檢查
        parseRatingTargetFromDoc(document, state.gameVer, null, null, null).then((rtRecs) => {
          if (!isCurrentCacheEpoch(opEpoch) || state.activePlayerScope !== opScope) return;
          if (!rtRecs.length) return;
          const merged = mergeScorePageIntoRecords(state.rawRecords, rtRecs);
          if (merged.changedCount > 0) {
            const scoreSave = persistScoresSnapshot(opEpoch, opScope, {
              records: merged.records,
              profile: state.profile,
              timestamp: state.timestamp,
              playlogCursor: state.playlogCursor,
              region: state.region,
              gameVer: state.gameVer,
              ratingData: state.ratingData,
            });
            if (scoreSave.ok) state.rawRecords = merged.records;
          }
        }).catch(() => {});
      }
    }

    // -----------------------------------------------------------------------
    // 視圖渲染
    // -----------------------------------------------------------------------
    function filterAndSort(list, forceRatingSort = false) {
      const q = state.search.trim().toLowerCase();
      const df = state.diffFilter;
      const out = list.filter((r) => {
        if (df !== 'all' && String(r.difficulty) !== df) return false;
        if (q && !matchesSongQuery(r, q, state.dxrMeta)) return false;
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
      const cu = getEffectiveCoverUrls(r.coverUrls || {});
      const wrapClass = isSmall ? 'tbl-cover-wrap' : 'cover-wrap';
      if (!cu.primary) {
        return `<div class="${wrapClass}"><span class="cover-ph">♪</span></div>`;
      }
      const fb1 = cu.fallback ? ` data-fb1="${esc(cu.fallback)}"` : '';
      const fb2 = cu.fallback2 ? ` data-fb2="${esc(cu.fallback2)}"` : '';
      return `<div class="${wrapClass}"><img class="cover-img" src="${esc(cu.primary)}"${fb1}${fb2} alt="" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" /><span class="cover-ph" style="display:none">♪</span></div>`;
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
      const recKey = getRecordKey(r);
      displayedRecordsMap.set(recKey, r);
      const meta = extractSheetMeta(state.dxrMeta, r);
      const tagPillsHtml =
        meta && meta.tags.length
          ? `<div class="tag-row">${meta.tags
              .slice(0, 2)
              .map((t) => `<span class="tag-pill" style="--tag-color:${esc(t.color)}">${esc(t.name)}</span>`)
              .join('')}</div>`
          : '';
      const pcEntry = state.mode !== 'friend' ? getPlayCountEntry(r) : null;
      const pcTagHtml = pcEntry
        ? `<span class="pc-mini-tag" title="已記錄遊玩次數（點擊睇詳情）">· ${pcEntry[0]}次</span>`
        : '';
      const tipText = r.fcapUnknown
        ? '點擊睇譜面詳情（此曲僅從對象曲清單補漏擷取，未能讀取 AP/FC 狀態）'
        : '點擊睇譜面詳情（物量 / 標籤 / 別名 / BPM / 遊玩次數）';
      return `<div class="song-card ${showOutDim && !r.isTarget ? 'out' : ''}" role="button" tabindex="0" data-detail-key="${esc(recKey)}" style="--diff-color:${color}" title="${esc(tipText)}">
        ${renderCoverHtml(r, false)}
        <div class="card-main">
          <div class="card-top">
            <span class="card-rank">#${displayIdx}${r.fcapUnknown ? ' ?' : ''}${pcTagHtml}</span>
            <div class="badges">
              ${ctBadge}
              <span class="badge badge-diff">${esc(DIFF_SHORT[r.difficulty])}</span>
              ${fcapBadge}${estBadge}
            </div>
          </div>
          <div class="card-name" title="${esc(r.songName)}">${esc(r.songName)}</div>
          ${tagPillsHtml}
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
      </div>`;
    }

    function formatShortTarget(name) {
      const s = String(name || '');
      const m = s.match(/\(([^)]+)\)/);
      return m ? m[1] : s;
    }

    function renderSuggestCard(r, displayIdx) {
      const color = DIFF_COLORS[r.difficulty] || '#a855f7';
      const ctBadge =
        r.chartType === ChartType.DX
          ? '<span class="badge badge-dx">DX</span>'
          : '<span class="badge badge-std">STD</span>';
      const fcapBadge = r.fcap
        ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}">${esc(r.fcap)}</span>`
        : '';
      const recKey = getRecordKey(r);
      displayedRecordsMap.set(recKey, r);
      const shortTarget = formatShortTarget(r.target.name);
      const costStr = `+${r.target.cost > 0 && r.target.cost < 0.01 ? r.target.cost.toFixed(4) : r.target.cost.toFixed(2)}%`;
      return `<div class="song-card" role="button" tabindex="0" data-detail-key="${esc(recKey)}" style="--diff-color:${color}" title="點擊睇譜面詳情（${esc(r.songName)}）">
        ${renderCoverHtml(r, false)}
        <div class="card-main">
          <div class="card-top">
            <span class="card-rank">#${displayIdx}</span>
            <div class="badges">
              ${ctBadge}
              <span class="badge badge-diff">${esc(DIFF_SHORT[r.difficulty])}</span>
              <span class="badge" style="background:#0f172a;color:#cbd5e1;border:1px solid #334155">${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</span>
              ${fcapBadge}
            </div>
          </div>
          <div class="card-name" title="${esc(r.songName)}">${esc(r.songName)}</div>
          <div class="card-bottom">
            <div>
              <span class="card-achv">${r.achievement.toFixed(4)}%</span>
              <span class="card-rank-title">${esc(r.rankTitle)}</span>
            </div>
            <div class="card-rt-wrap">
              <div class="card-rt" style="font-size:15px">${r.intRating}${r.apBonus ? '<span style="font-size:9.5px;color:#fde047;margin-left:1px">+1</span>' : ''}</div>
            </div>
          </div>
          <div class="suggest-target-row" title="目標：${esc(r.target.name)}，需升 +${r.target.cost.toFixed(r.target.name === 'AP' ? 2 : 4)}%">
            <span class="suggest-target-name">→ ${esc(shortTarget)}</span>
            <span class="suggest-target-delta">+${r.target.delta} R</span>
            <span class="suggest-target-cost">${costStr}</span>
          </div>
        </div>
      </div>`;
    }

    function renderUnplayedCard(r, displayIdx) {
      const color = DIFF_COLORS[r.difficulty] || '#a855f7';
      const ctBadge =
        r.chartType === ChartType.DX
          ? '<span class="badge badge-dx">DX</span>'
          : '<span class="badge badge-std">STD</span>';
      const estBadge = r.isEstimated
        ? '<span class="badge badge-est" title="暫無精確官方定數，以等級下限估算">估算~</span>'
        : '';
      const recKey = getRecordKey(r);
      displayedRecordsMap.set(recKey, r);
      const meta = extractSheetMeta(state.dxrMeta, r);
      const tagPillsHtml =
        meta && meta.tags.length
          ? `<div class="tag-row">${meta.tags
              .slice(0, 2)
              .map((t) => `<span class="tag-pill" style="--tag-color:${esc(t.color)}">${esc(t.name)}</span>`)
              .join('')}</div>`
          : '';
      return `<div class="song-card" role="button" tabindex="0" data-detail-key="${esc(recKey)}" style="--diff-color:${color}" title="點擊睇譜面詳情（${esc(r.songName)}）">
        ${renderCoverHtml(r, false)}
        <div class="card-main">
          <div class="card-top">
            <span class="card-rank">#${displayIdx} 未玩</span>
            <div class="badges">
              ${ctBadge}
              <span class="badge badge-diff">${esc(DIFF_SHORT[r.difficulty])}</span>
              <span class="badge" style="background:#0f172a;color:#cbd5e1;border:1px solid #334155">${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</span>
              ${estBadge}
            </div>
          </div>
          <div class="card-name" title="${esc(r.songName)}">${esc(r.songName)}</div>
          ${tagPillsHtml}
          <div class="unplayed-row">
            <span style="color:#bae6fd;font-weight:800">門檻 ${esc(r.reqRank)} (+${r.floorDelta} R)</span>
            <span style="color:#fde047;font-weight:900">SSS+ +${r.maxDelta} R</span>
          </div>
          <div class="meta" style="margin-top:2px">SSS+ 可達 <b>${r.sssPlusRating}</b> R · 門檻評分 ${r.reqRating} R (${r.reqAchv.toFixed(1)}%)</div>
        </div>
      </div>`;
    }

    function renderUnplayedTable(list) {
      if (!list.length) {
        return '<div style="padding:16px;text-align:center;color:#94a3b8;font-size:12px;">沒有符合條件的未玩歌曲。</div>';
      }
      const rows = list
        .map((r, i) => {
          const recKey = getRecordKey(r);
          displayedRecordsMap.set(recKey, r);
          const color = DIFF_COLORS[r.difficulty] || '#a855f7';
          const ctBadge = `<span class="badge ${r.chartType === ChartType.DX ? 'badge-dx' : 'badge-std'}">${esc(getChartTypeName(r.chartType))}</span>`;
          return `<tr>
            <td class="num td-idx">${i + 1}</td>
            <td class="name-col td-name"><button type="button" class="tbl-song-btn" data-detail-key="${esc(recKey)}" title="${esc(r.songName)}">${esc(r.songName)}</button></td>
            <td class="td-meta">${ctBadge}</td>
            <td class="td-meta" style="color:${color};font-weight:800">${esc(DIFF_SHORT[r.difficulty])}</td>
            <td class="num td-lv">${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</td>
            <td class="td-target" style="color:#bae6fd;font-weight:800">${esc(r.reqRank)} (${r.reqRating})</td>
            <td class="num td-delta" style="color:#4ade80;font-weight:800">+${r.floorDelta}</td>
            <td class="num td-cost" style="color:#fde047;font-weight:800">+${r.maxDelta}</td>
          </tr>`;
        })
        .join('');
      return `<div class="table-wrap"><table class="b50-tbl is-suggest">
        <thead><tr><th class="num">#</th><th>歌曲</th><th>類型</th><th>難度</th><th class="num">定數</th><th>最低進榜</th><th class="num">進榜增</th><th class="num">SSS+增</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
    }

    function renderTable(list, isSuggest = false, offset = 0) {
      if (!list.length) {
        return '<div style="padding:18px;text-align:center;color:#94a3b8;font-size:12px;">沒有符合條件的歌曲。</div>';
      }
      const rows = list
        .map((r, i) => {
          const recKey = getRecordKey(r);
          displayedRecordsMap.set(recKey, r);
          const color = DIFF_COLORS[r.difficulty] || '#a855f7';
          const ctBadge = `<span class="badge ${r.chartType === ChartType.DX ? 'badge-dx' : 'badge-std'}">${esc(getChartTypeName(r.chartType))}</span>`;
          const fcapBadge = r.fcap
            ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}">${esc(r.fcap)}</span>`
            : r.fcapUnknown
              ? '<span style="color:#fcd34d" title="對象曲清單無 AP/FC 資料">?</span>'
              : '-';
          const compactFcap = r.fcap
            ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}" style="font-size:9px;padding:0 3px">${esc(r.fcap)}</span>`
            : '';
          const shortTarget = isSuggest ? formatShortTarget(r.target.name) : '';
          const compactCost = isSuggest
            ? `+${r.target.cost > 0 && r.target.cost < 0.01 ? r.target.cost.toFixed(4) : r.target.cost.toFixed(2)}%`
            : '';
          const wideCost = isSuggest
            ? `+${r.target.cost.toFixed(r.target.name === 'AP' ? 2 : 4)}%`
            : '';
          const extra = isSuggest
            ? `<td class="num col-wide" style="color:#7dd3fc;font-weight:700">${esc(r.target.name)}</td>
               <td class="num col-compact td-target" style="color:#7dd3fc;font-weight:800" title="${esc(r.target.name)}"><span class="p-lbl">→ </span>${esc(shortTarget)}</td>
               <td class="num td-delta" style="color:#4ade80;font-weight:800">+${r.target.delta}<span class="p-lbl"> R</span></td>
               <td class="num col-wide">${wideCost}</td>
               <td class="num col-compact td-cost" title="${wideCost}">${compactCost}</td>`
            : `<td class="num col-wide">${r.version >= 0 ? esc(getVersionName(r.version)) : '?'}</td>`;
          return `<tr>
            <td class="num td-rank">${r.rankNo || i + 1 + offset}</td>
            <td class="name-col td-song" title="${esc(r.songName)}"><div class="tbl-song-cell">${renderCoverHtml(r, true)}<button type="button" class="tbl-song-btn" data-detail-key="${esc(recKey)}">${esc(r.songName)}</button></div></td>
            <td class="col-wide">${ctBadge}</td>
            <td class="col-wide" style="color:${color};font-weight:800">${esc(DIFF_SHORT[r.difficulty])}</td>
            <td class="num col-wide">${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</td>
            <td class="col-compact td-meta"><span class="tbl-meta-line">${ctBadge}<span style="color:${color};font-weight:800">${esc(DIFF_SHORT[r.difficulty])}</span><span>${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</span></span></td>
            <td class="num col-wide">${r.achievement.toFixed(4)}%</td>
            <td class="col-wide">${esc(r.rankTitle)}</td>
            <td class="col-wide">${fcapBadge}</td>
            <td class="num col-compact td-score"><div>${r.achievement.toFixed(isSuggest ? 2 : 4)}%</div><div class="tbl-score-sub"><span>${esc(r.rankTitle)}</span>${compactFcap}</div></td>
            <td class="num td-rt" style="color:#7dd3fc;font-weight:800">${r.intRating}${r.apBonus ? '<span class="col-wide"> (+1)</span><span class="col-compact" style="color:#fde047;font-size:9px">+1</span>' : ''}</td>
            ${extra}
          </tr>`;
        })
        .join('');

      return `<div class="table-wrap"><table class="b50-tbl${isSuggest ? ' is-suggest' : ''}">
        <thead><tr>
          <th class="num">#</th>
          <th>歌曲</th>
          <th class="col-wide">類型</th>
          <th class="col-wide">難度</th>
          <th class="num col-wide">定數</th>
          <th class="col-compact">譜面</th>
          <th class="num col-wide">達成率</th>
          <th class="col-wide">評價</th>
          <th class="col-wide">FC/AP</th>
          <th class="num col-compact">成績</th>
          <th class="num">R 值</th>
          ${isSuggest ? '<th class="num col-wide">目標</th><th class="num col-compact">目標</th><th class="num">升分</th><th class="num col-wide">距離</th><th class="num col-compact">距離</th>' : '<th class="num col-wide">版本</th>'}
        </tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
    }

    function renderHeader() {
      if (!$header) return;
      const versionOptions = SUPPORTED_VERSIONS.slice()
        .reverse()
        .map(
          (v) =>
            `<option value="${v}" ${v === state.gameVer ? 'selected' : ''}>${esc(getVersionName(v))}${v >= GameVersion.CiRCLE ? ' (AP+1)' : ''}</option>`
        )
        .join('');
      const extraVerOpt = !MAGIC_URLS[state.gameVer]
        ? `<option value="${state.gameVer}" selected>v${state.gameVer} (新版本)</option>`
        : '';
      const isFriendMode = state.mode === 'friend' && state.selectedFriend;
      const activeTime = isFriendMode ? state.friendTimestamp : state.timestamp;
      const activeRatingData = isFriendMode ? state.friendRatingData : state.ratingData;
      const headerRtHtml =
        activeRatingData && typeof activeRatingData.total === 'number'
          ? `<span class="header-rt">R ${activeRatingData.total}</span>`
          : '';

      $modal.classList.toggle('settings-open', Boolean(state.settingsOpen));

      $header.innerHTML = `
        <div class="title-wrap">
          <span class="title"><span class="lbl-full">maimai DX B50 檢視器</span><span class="lbl-short">maimai B50</span></span>
          ${headerRtHtml}
          <span class="meta">${activeTime ? `更新：${esc(formatTime(activeTime))}` : '尚未擷取'}</span>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-settings ${state.settingsOpen ? 'active' : ''}" id="btn-settings" title="展開/收合區服、版本同定數設定">⚙️</button>
          <button type="button" class="btn btn-primary" id="btn-fetch" ${state.loading ? 'disabled' : ''}>
            ${state.loading ? '同步中...' : state.rawRecords.length ? `<span class="lbl-full">${isFriendMode ? '↻ 擷取自己' : '⚡ 極速更新'}</span><span class="lbl-short">⚡ 更新</span>` : `<span class="lbl-full">🚀 立即擷取</span><span class="lbl-short">🚀 擷取</span>`}
          </button>
          <button type="button" class="btn btn-close" id="btn-close" title="關閉 (Esc)">×</button>
        </div>
        <div class="header-selects">
          <select id="sel-region" title="區服">
            <option value="intl" ${state.region === 'intl' ? 'selected' : ''}>國際版 (INTL)</option>
            <option value="jp" ${state.region === 'jp' ? 'selected' : ''}>日本版 (JP)</option>
          </select>
          <select id="sel-ver" title="計分版本">${extraVerOpt}${versionOptions}</select>
          ${state.rawRecords.length ? `<button type="button" class="btn" id="btn-fetch-full" ${state.loading ? 'disabled' : ''} title="略過差量同步，強制重新掃描全部 5 個難度清單">↻ 全量重抓</button>` : ''}
        </div>
      `;

      shadow.getElementById('btn-fetch').onclick = () => runFullFetch({ forceFull: false });
      const $fullBtn = shadow.getElementById('btn-fetch-full');
      if ($fullBtn) $fullBtn.onclick = () => runFullFetch({ forceFull: true });
      shadow.getElementById('btn-close').onclick = () => toggleModal(false);
      const $setBtn = shadow.getElementById('btn-settings');
      if ($setBtn) {
        $setBtn.onclick = () => {
          state.settingsOpen = !state.settingsOpen;
          $modal.classList.toggle('settings-open', state.settingsOpen);
          $setBtn.classList.toggle('active', state.settingsOpen);
        };
      }
      shadow.getElementById('sel-region').onchange = (e) => {
        state.region = e.target.value;
        if (!trySaveBootMeta({ region: state.region }).ok) {
          showToast('⚠️ 區服設定未能寫入 localStorage');
        }
        ensureDbAndRecalc(true);
      };
      shadow.getElementById('sel-ver').onchange = (e) => {
        state.gameVer = parseInt(e.target.value, 10);
        if (!trySaveBootMeta({ gameVer: state.gameVer }).ok) {
          showToast('⚠️ 版本設定未能寫入 localStorage');
        }
        ensureDbAndRecalc(true);
      };
    }

    function renderDbBar() {
      if (!$dbBar) return;
      const activeLabel = state.activeSource
        ? SOURCE_LABELS[state.activeSource] || state.activeSource
        : '尚未載入';
      const timeInfo = state.sourceUpdatedAt
        ? `來源更新：${formatTime(state.sourceUpdatedAt)}`
        : state.dbFetchedAt
          ? `快取時間：${formatTime(state.dbFetchedAt)}`
          : '自動高速來源：預編譯包 → magic.json → DXRating → otoge-db';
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
          <label class="toggle-label" title="停用後不會向 otoge-db / reiwa / DXRating 請求或預載封面圖片">
            <input type="checkbox" id="chk-third-party-covers" ${state.loadThirdPartyCovers ? 'checked' : ''} />
            <span>第三方封面</span>
          </label>
          <select id="sel-db-src" title="選擇歌曲定數來源" ${state.loading || state.dbRefreshing ? 'disabled' : ''}>
            <option value="auto" ${state.dbSource === 'auto' ? 'selected' : ''}>自動高速 (推薦)</option>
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
        const ok = savePrefs({ showPageConstants: state.showPageConstants });
        if (state.showPageConstants) {
          if (!state.baseDb) await ensureDbAndRecalc(true, false);
          else replacePageLevelsWithConstants(state.baseDb, state.gameVer);
          if (ok) showToast('已開啟頁面顯示定數');
        } else {
          restorePageLevels();
          if (ok) showToast('已還原頁面原本等級顯示');
        }
      };
      shadow.getElementById('chk-third-party-covers').onchange = (e) => {
        state.loadThirdPartyCovers = e.target.checked;
        const ok = savePrefs({ loadThirdPartyCovers: state.loadThirdPartyCovers });
        if (!state.loadThirdPartyCovers) {
          cancelCoverPrewarm();
          abortActiveThirdPartyCoverRequests();
          if (ok) showToast('已停用第三方封面載入與背景預載');
        } else {
          if (state.ratingData && state.ratingData.newRecords) {
            const opEpoch = getCacheEpoch();
            prewarmB50CoversIdle(state.ratingData, {
              allowThirdParty: true,
              isThirdPartyAllowed: () => Boolean(state.loadThirdPartyCovers),
              isGlobalEpochValid: () => isCurrentCacheEpoch(opEpoch),
            });
          }
          if (ok) showToast('已啟用第三方封面載入');
        }
        renderResults();
        if (state.detailRecord) renderDetailModal();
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

    function bindFriendBanner() {
      const backBtn = shadow.getElementById('btn-back-self');
      if (backBtn) {
        backBtn.onclick = () => {
          state.mode = 'self';
          state.tab = 'b50';
          state.navScreen = 'page';
          state.navAnim = 'page-in';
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

    function animateSegIndicator(el, fromIdx, toIdx) {
      if (!el || !el.style || typeof el.style.setProperty !== 'function' || fromIdx === toIdx) return;
      el.style.transition = 'none';
      el.style.setProperty('--seg-idx', String(fromIdx));
      void el.offsetWidth;
      el.style.transition = '';
      el.style.setProperty('--seg-idx', String(toIdx));
    }

    function renderStatsTab($res, d) {
      const allRecords = d.allRecords || d.newRecords.concat(d.oldRecords);
      const subtabDefs = [
        { id: 'plates', icon: '🏅', label: '名牌' },
        { id: 'matrix', icon: '📊', label: '矩陣' },
        { id: 'board', icon: '🧩', label: '完成表' },
        { id: 'dxstars', icon: '✦', label: 'DX星' },
        { id: 'tags', icon: '🏷️', label: '配置' },
      ];
      const activeSubIdx = Math.max(0, subtabDefs.findIndex((s) => s.id === state.statsSubTab));
      const subtabsHtml = `<div class="seg-track stats-seg" id="stats-seg" style="--seg-count:5;--seg-idx:${activeSubIdx};--seg-active-bg:linear-gradient(135deg,rgba(251,191,36,0.24),rgba(56,189,248,0.24));--seg-active-border:rgba(251,191,36,0.68)">
        <div class="seg-indicator" id="stats-seg-ind"></div>
        ${subtabDefs
          .map(
            (st) => `<button type="button" class="seg-btn ${state.statsSubTab === st.id ? 'active' : ''}" data-subtab="${st.id}" title="${esc(st.label)}">
              <span class="seg-ico" aria-hidden="true">${st.icon}</span>
              <span class="seg-lbl">${esc(st.label)}</span>
            </button>`
          )
          .join('')}
      </div>`;

      let contentHtml = '';
      if (state.statsSubTab === 'plates') {
        const opts = getPlateOptions(state.gameVer);
        if (!opts.some((o) => o.key === state.plateVer)) {
          state.plateVer = opts[1] ? opts[1].key : 'mai';
        }
        const plate = matchPlateRecords(state.baseDb, allRecords, state.region, state.gameVer, state.plateVer);
        const shortTitle = getPlateShortTitle(state.plateVer);
        const activeCrit = plate.criteria.find((c) => c.id === state.plateMissingCriterion) || plate.criteria[2];
        const missingByDiff = new Map();
        plate.diffs.forEach((df) => missingByDiff.set(df, []));
        plate.items.forEach((it) => {
          if (!activeCrit.check(it)) {
            missingByDiff.get(it.difficulty)?.push(it);
          }
        });

        const barsHtml = plate.summary
          .map(
            (s) => `<div class="bar-row">
              <div class="bar-top">
                <span><b>${esc(shortTitle)}${s.id === 'clear' ? '' : esc(s.label.split(' ')[0])}</b> <span class="meta">${esc(s.label)}</span></span>
                <span><b>${s.done}</b> / ${s.total} (${s.pct.toFixed(1)}%)</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, s.pct).toFixed(1)}%"></div></div>
            </div>`
          )
          .join('');

        const missingHtml = plate.diffs
          .slice()
          .reverse()
          .map((df) => {
            const list = (missingByDiff.get(df) || []).sort((a, b) => b.level - a.level || b.achv - a.achv);
            if (!list.length) {
              return `<div style="font-size:12px;color:#4ade80;margin-top:8px">✓ ${esc(DIFF_TEXT[df])}：全部達成！</div>`;
            }
            const shown = list.slice(0, 150);
            return `<details class="drawer" style="margin-top:8px" ${df === Difficulty.MASTER ? 'open' : ''}>
              <summary style="color:${DIFF_COLORS[df]}">${esc(DIFF_TEXT[df])} 未達成（${list.length} 張）</summary>
              <div class="missing-list">${shown
                .map((it) => {
                  const recKey = it.key;
                  displayedRecordsMap.set(
                    recKey,
                    it.rec || {
                      _key: recKey,
                      songName: it.songName,
                      genre: it.genre,
                      chartType: it.chartType,
                      difficulty: it.difficulty,
                      level: it.level,
                      isEstimated: it.isEstimated,
                      version: it.debut,
                      achievement: 0,
                      fcap: null,
                      sync: null,
                      dxscore: null,
                    }
                  );
                  const statusTxt = it.rec
                    ? `${it.achv.toFixed(2)}%${it.fcap ? ` ${it.fcap}` : ''}${it.sync ? ` ${it.sync}` : ''}`
                    : '未玩';
                  return `<div class="missing-item" role="button" tabindex="0" data-detail-key="${esc(recKey)}" title="${esc(it.songName)}">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0">[${esc(getChartTypeName(it.chartType))}] ${esc(it.songName)}</span>
                    <span style="flex-shrink:0;color:#94a3b8;font-variant-numeric:tabular-nums">${it.level.toFixed(1)} · ${esc(statusTxt)}</span>
                  </div>`;
                })
                .join('')}</div>
              ${list.length > 150 ? `<div class="meta" style="margin-top:6px">只顯示前 150 張（共 ${list.length} 張）</div>` : ''}
            </details>`;
          })
          .join('');

        contentHtml = `<div class="plate-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <label class="meta" for="sel-plate-ver">版本牌：</label>
              <select id="sel-plate-ver">${opts.map((o) => `<option value="${esc(o.key)}" ${o.key === state.plateVer ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
            </div>
            <span class="meta">對象譜面共 ${plate.total} 張（${state.plateVer === 'mai' ? '含 Re:MASTER' : 'BAS～MAS'}）</span>
          </div>
          ${plate.total ? barsHtml : '<div class="alert alert-warn">目前定數來源未收錄呢個版本嘅譜面資料。</div>'}
          <div class="meta" style="margin-top:8px">註：「舞舞 (FSD)」需由成績清單擷取到 sync 狀態；補漏或好友未記錄項目可能顯示未達成。v27 MAGiCAL 暫不猜測未確認漢字。</div>
        </div>
        ${plate.total ? `<div class="plate-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
            <span class="section-title">未達成曲目清單</span>
            <select id="sel-plate-crit">${plate.criteria.map((c) => `<option value="${esc(c.id)}" ${c.id === state.plateMissingCriterion ? 'selected' : ''}>檢視未達：${esc(c.label)}</option>`).join('')}</select>
          </div>
          ${missingHtml}
        </div>` : ''}`;
      } else if (state.statsSubTab === 'matrix') {
        const rows = computeLevelRankMatrix(state.baseDb, allRecords, state.region, state.gameVer, state.showLowLevels);
        const cell = (val, total) => {
          const cls = total > 0 && val >= total ? 'num matrix-full' : 'num';
          return `<td class="${cls}">${val}</td>`;
        };
        contentHtml = `<div class="plate-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <span class="section-title">等級 × 評價累積完成度</span>
            <label class="toggle-label"><input type="checkbox" id="chk-low-lv" ${state.showLowLevels ? 'checked' : ''} /><span>顯示低等級 (7–11+)</span></label>
          </div>
          <div class="table-wrap"><table>
            <thead><tr>
              <th>等級</th><th class="num">總數</th><th class="num">已玩</th>
              <th class="num">SSS+</th><th class="num">SSS</th><th class="num">SS+</th>
              <th class="num">SS</th><th class="num">S+</th><th class="num">S</th>
              <th class="num">AP</th><th class="num">FC</th>
            </tr></thead>
            <tbody>${rows
              .map(
                (r) => `<tr>
                  <td style="font-weight:800">${esc(r.bucket)}</td>
                  <td class="num" style="color:#94a3b8">${r.total || '-'}</td>
                  ${cell(r.played, r.total)}
                  ${cell(r.sssp, r.total)}${cell(r.sss, r.total)}${cell(r.ssp, r.total)}
                  ${cell(r.ss, r.total)}${cell(r.sp, r.total)}${cell(r.s, r.total)}
                  ${cell(r.ap, r.total)}${cell(r.fc, r.total)}
                </tr>`
              )
              .join('')}</tbody>
          </table></div>
          <div class="meta" style="margin-top:8px">數字為累積達成張數（例如 SSS+ 同時計入 SSS～S）；全清會顯示綠色。</div>
        </div>`;
      } else if (state.statsSubTab === 'board') {
        const lvOpts = state.showLowLevels
          ? ['15', '14+', '14', '13+', '13', '12+', '12', '11+', '11', '10+', '10', '9+', '9', '8+', '8', '7+', '7']
          : ['15', '14+', '14', '13+', '13', '12+', '12'];
        if (!lvOpts.includes(state.boardLevel)) {
          state.boardLevel = '14';
        }
        if (!state.baseDb) {
          contentHtml = `<div class="alert alert-warn">尚未載入歌曲定數資料庫，請先撳右上角 ⚙️ →「更新定數」後再檢視定數完成表。</div>`;
        } else {
          const board = buildLevelBoardData(state.baseDb, allRecords, state.region, state.gameVer, state.boardLevel);
          const st = board.stats;
          const pillItems = [
            { k: 'CLEAR/ALL', v: `${st.clear}/${st.all}` },
            { k: 'S', v: st.s },
            { k: 'S+', v: st.sp },
            { k: 'SS', v: st.ss },
            { k: 'SS+', v: st.ssp },
            { k: 'SSS', v: st.sss },
            { k: 'SSS+', v: st.sssp },
            { k: 'SYNC', v: st.sync },
            { k: 'FC', v: st.fc },
            { k: 'FC+', v: st.fcp },
            { k: 'AP', v: st.ap },
            { k: 'AP+', v: st.app },
            { k: 'FS', v: st.fs },
            { k: 'FS+', v: st.fsp },
            { k: 'FDX', v: st.fdx },
            { k: 'FDX+', v: st.fdxp },
          ];
          const pillsHtml = `<div class="board-pills">${pillItems
            .map((p) => `<div class="board-pill"><span class="board-pill-k">${esc(p.k)}</span><span class="board-pill-v">${esc(p.v)}</span></div>`)
            .join('')}</div>`;
          const rowsHtml = board.groups.length
            ? board.groups
                .map(
                  (g) => `<div class="board-row">
                    <div class="board-row-lbl">${esc(g.subLabel)}<div class="meta" style="font-size:10px;margin-top:2px">${g.items.filter((x) => x.achievement >= 100.0).length}/${g.items.length}</div></div>
                    <div class="board-tiles">${g.items
                      .map((it) => {
                        const detailRec = it.rec
                          ? { ...it.rec, coverUrls: it.coverUrls }
                          : {
                              _key: it.key,
                              songName: it.songName,
                              genre: it.genre,
                              chartType: it.chartType,
                              difficulty: it.difficulty,
                              level: it.level,
                              isEstimated: it.isEstimated,
                              version: it.debut,
                              achievement: 0,
                              fcap: null,
                              sync: null,
                              dxscore: null,
                              coverUrls: it.coverUrls,
                            };
                        displayedRecordsMap.set(it.key, detailRec);
                        const diffCol = DIFF_COLORS[it.difficulty] || '#a855f7';
                        const rCls = getBoardRankClass(it);
                        const cu = getEffectiveCoverUrls(it.coverUrls || {});
                        const imgHtml = cu.primary
                          ? `<img class="cover-img" src="${esc(cu.primary)}"${cu.fallback ? ` data-fb1="${esc(cu.fallback)}"` : ''}${cu.fallback2 ? ` data-fb2="${esc(cu.fallback2)}"` : ''} alt="" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" /><span class="cover-ph" style="display:none">♪</span>`
                          : `<span class="cover-ph">♪</span>`;
                        const ctShort = it.chartType === ChartType.DX ? 'DX' : 'STD';
                        const fTag = it.fcap || (it.sync && ['FS', 'FS+', 'FSD', 'FSD+'].includes(it.sync) ? it.sync : '');
                        const tip = `${it.songName} (${DIFF_SHORT[it.difficulty]} ${it.decKey}) · ${it.played ? `${it.achievement.toFixed(4)}% ${it.rankTitle}` : '未玩'}`;
                        return `<div class="board-tile ${rCls}" role="button" tabindex="0" data-detail-key="${esc(it.key)}" style="--diff-color:${diffCol}" title="${esc(tip)}">
                          ${imgHtml}
                          <span class="board-tile-ct ${it.chartType === ChartType.DX ? '' : 'std'}">${ctShort}</span>
                          <div class="board-tile-scrim">${it.played ? esc(it.rankTitle) : '未玩'}</div>
                          ${fTag ? `<span class="board-tile-fc ${fTag.includes('AP') ? 'ap' : ''}">${esc(fTag)}</span>` : ''}
                        </div>`;
                      })
                      .join('')}</div>
                  </div>`
                )
                .join('')
            : `<div class="alert alert-warn">目前曲庫喺 LEVEL ${esc(state.boardLevel)} 未有譜面資料。</div>`;
          contentHtml = `<div class="plate-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <label class="meta" for="sel-board-level">等級：</label>
                <select id="sel-board-level">${lvOpts.map((lv) => `<option value="${esc(lv)}" ${lv === state.boardLevel ? 'selected' : ''}>LEVEL ${esc(lv)}</option>`).join('')}</select>
                <label class="toggle-label"><input type="checkbox" id="chk-board-low" ${state.showLowLevels ? 'checked' : ''} /><span>含 7–11+</span></label>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <select id="sel-board-theme" aria-label="匯出圖片主題">
                  <option value="pastel" ${state.posterTheme === 'pastel' ? 'selected' : ''}>明亮粉彩</option>
                  <option value="dark" ${state.posterTheme === 'dark' ? 'selected' : ''}>深色科技</option>
                </select>
                <button type="button" class="btn btn-primary" id="btn-exp-board-png" ${state.posterGenerating ? 'disabled' : ''}>${state.posterGenerating ? '產生圖片中...' : '🖼️ 匯出此等級圖'}</button>
              </div>
            </div>
            ${pillsHtml}
            ${rowsHtml}
            <div class="meta" style="margin-top:10px">點擊任何方格可查看譜面詳情與遊玩次數。已下載嘅封面會自動快取於本地 IndexedDB，再出圖／轉主題秒開！</div>
          </div>`;
        }
      } else if (state.statsSubTab === 'dxstars') {
        const dxStats = computeDxStarStats(allRecords);
        if (!dxStats.totalWithDx) {
          contentHtml = `<div class="alert alert-warn">目前檢視嘅成績未包含 DX Score 數據（例如好友模式唔提供 DX Score，或係舊版快取）。請切換回自己模式並按右上角 ⚙️ →「全量重抓」後再睇。</div>`;
        } else {
          const bars = DX_STAR_DEFS.map((def) => {
            const cnt = dxStats.counts[def.stars] || 0;
            const pct = dxStats.totalWithDx ? (cnt / dxStats.totalWithDx) * 100 : 0;
            return `<div class="bar-row">
              <div class="bar-top">
                <span style="color:${def.color};font-weight:800">${esc(def.label)}</span>
                <span><b>${cnt}</b> 張 (${pct.toFixed(1)}%)</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.min(100, pct).toFixed(1)}%;background:${def.color}"></div></div>
            </div>`;
          }).join('');
          const topRows = dxStats.topList
            .map((r, i) => {
              const recKey = getRecordKey(r);
              displayedRecordsMap.set(recKey, r);
              return `<tr>
                <td class="num">${i + 1}</td>
                <td class="name-col"><button type="button" class="tbl-song-btn" data-detail-key="${esc(recKey)}">${esc(r.songName)}</button></td>
                <td><span class="badge ${r.chartType === ChartType.DX ? 'badge-dx' : 'badge-std'}">${esc(getChartTypeName(r.chartType))}</span></td>
                <td style="color:${DIFF_COLORS[r.difficulty]};font-weight:800">${esc(DIFF_SHORT[r.difficulty])}</td>
                <td class="num">${r.dxscore.player}/${r.dxscore.max}</td>
                <td class="num" style="font-weight:800;color:#7dd3fc">${(r.dxscore.ratio * 100).toFixed(2)}%</td>
                <td class="num" style="font-weight:800">✦${r.dxStars}</td>
              </tr>`;
            })
            .join('');
          contentHtml = `<div class="plate-card">
            <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:10px">
              <span class="section-title">DX Score 星星分布</span>
              <span class="meta">已收錄 ${dxStats.totalWithDx} / ${dxStats.totalPlayed} 張 · 平均比例 <b style="color:#7dd3fc">${dxStats.avgRatio.toFixed(2)}%</b></span>
            </div>
            ${bars}
            <div class="meta" style="margin-top:6px">註：✦1–✦5 為 maimai DX 官方分級；✦6 (99%+) / ✦7 (100%) 為社群進階統計標準。</div>
          </div>
          <div class="plate-card">
            <div class="section-title" style="margin-bottom:8px">DX 比例最高前 15 張</div>
            <div class="table-wrap"><table>
              <thead><tr><th class="num">#</th><th>歌曲</th><th>類型</th><th>難度</th><th class="num">DX 分數</th><th class="num">比例</th><th class="num">星數</th></tr></thead>
              <tbody>${topRows}</tbody>
            </table></div>
          </div>`;
        }
      } else if (state.statsSubTab === 'tags') {
        if (!state.dxrMeta) {
          contentHtml = `<div class="plate-card" style="text-align:center;padding:24px 14px">
            <div style="font-size:15px;font-weight:800;margin-bottom:6px">尚未載入 DXRating 譜面配置標籤</div>
            <div class="meta" style="margin-bottom:12px">${state.dxrMetaError ? esc(state.dxrMetaError) : '載入預編譯精簡標籤包一次後會快取喺本地 24 小時，即可分析錯位、轉圈、絕讚段、散打等配置嘅強弱表現。'}</div>
            <button type="button" class="btn btn-primary" id="btn-stats-load-meta" ${state.dxrMetaLoading ? 'disabled' : ''}>${state.dxrMetaLoading ? '載入中...' : '🏷️ 立即載入 DXRating 標籤數據'}</button>
          </div>`;
        } else {
          const tagStats = computeTagStats(allRecords, state.dxrMeta);
          if (!tagStats.length) {
            contentHtml = `<div class="alert alert-warn">目前成績未配對到任何 DXRating 標籤譜面（多數標籤集中喺高難度 Master / Re:Master）。</div>`;
          } else {
            contentHtml = `<div class="plate-card">
              <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:10px">
                <span class="section-title">配置標籤強弱分析（各組按平均達成率由弱至強）</span>
                <span class="meta">共配對 ${tagStats.length} 個標籤</span>
              </div>
              ${tagStats
                .map(
                  (t) => `<details class="tag-detail-item" style="--tag-color:${esc(t.color)}">
                    <summary style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                      <span><b style="color:${esc(t.color)}">${esc(t.name)}</b> <span class="meta">(${esc(t.groupName)} · ${t.count} 張)</span></span>
                      <span style="font-variant-numeric:tabular-nums">平均 <b>${t.avgAchv.toFixed(3)}%</b> · R <b>${t.avgRating.toFixed(1)}</b> · SSS+ <b>${t.sssp}</b></span>
                    </summary>
                    ${t.desc ? `<div class="meta" style="margin-top:6px;line-height:1.45">${formatTagDescHtml(t.desc)}</div>` : ''}
                    <div style="margin-top:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">
                      <div>
                        <div style="font-size:11px;font-weight:800;color:#4ade80;margin-bottom:4px">表現最好 Top 3</div>
                        ${t.best
                          .map((r) => {
                            const rk = getRecordKey(r);
                            displayedRecordsMap.set(rk, r);
                            return `<div class="missing-item" role="button" tabindex="0" data-detail-key="${esc(rk)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.songName)} (${esc(DIFF_SHORT[r.difficulty])})</span><span style="flex-shrink:0;color:#4ade80">${r.achievement.toFixed(3)}%</span></div>`;
                          })
                          .join('')}
                      </div>
                      <div>
                        <div style="font-size:11px;font-weight:800;color:#f87171;margin-bottom:4px">較弱 / 可重點練 3 首</div>
                        ${t.worst
                          .map((r) => {
                            const rk = getRecordKey(r);
                            displayedRecordsMap.set(rk, r);
                            return `<div class="missing-item" role="button" tabindex="0" data-detail-key="${esc(rk)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.songName)} (${esc(DIFF_SHORT[r.difficulty])})</span><span style="flex-shrink:0;color:#fca5a5">${r.achievement.toFixed(3)}%</span></div>`;
                          })
                          .join('')}
                      </div>
                    </div>
                  </details>`
                )
                .join('')}
            </div>`;
          }
        }
      }

      $res.innerHTML = subtabsHtml + `<div class="mai-anim-up">${contentHtml}</div>`;
      const subOrder = ['plates', 'matrix', 'board', 'dxstars', 'tags'];
      const curSubIdx = Math.max(0, subOrder.indexOf(state.statsSubTab));
      const $subInd = shadow.getElementById('stats-seg-ind');
      if ($subInd && state.prevStatsSubIdx !== curSubIdx) {
        animateSegIndicator($subInd, state.prevStatsSubIdx, curSubIdx);
        state.prevStatsSubIdx = curSubIdx;
      }
      $res.querySelectorAll('[data-subtab]').forEach((btn) => {
        btn.onclick = () => {
          const next = btn.dataset.subtab;
          if (next === state.statsSubTab) return;
          state.prevStatsSubIdx = Math.max(0, subOrder.indexOf(state.statsSubTab));
          state.statsSubTab = next;
          renderResults();
          if (state.statsSubTab === 'tags' && !state.dxrMeta) {
            ensureDxrMeta(false);
          }
        };
      });
      const $pv = shadow.getElementById('sel-plate-ver');
      if ($pv) $pv.onchange = (e) => { state.plateVer = e.target.value; renderResults(); };
      const $pc = shadow.getElementById('sel-plate-crit');
      if ($pc) $pc.onchange = (e) => { state.plateMissingCriterion = e.target.value; renderResults(); };
      const $low = shadow.getElementById('chk-low-lv');
      if ($low) $low.onchange = (e) => { state.showLowLevels = e.target.checked; renderResults(); };
      const $bLv = shadow.getElementById('sel-board-level');
      if ($bLv) $bLv.onchange = (e) => { state.boardLevel = e.target.value; renderResults(); };
      const $bLow = shadow.getElementById('chk-board-low');
      if ($bLow) $bLow.onchange = (e) => { state.showLowLevels = e.target.checked; renderResults(); };
      const $bTheme = shadow.getElementById('sel-board-theme');
      if ($bTheme) {
        $bTheme.onchange = (e) => {
          state.posterTheme = e.target.value;
          savePrefs({ posterTheme: state.posterTheme });
        };
      }
      const $bExp = shadow.getElementById('btn-exp-board-png');
      if ($bExp) $bExp.onclick = () => triggerLevelBoardExport(state.boardLevel);
      const $stLoad = shadow.getElementById('btn-stats-load-meta');
      if ($stLoad) $stLoad.onclick = () => ensureDxrMeta(false);
    }

    function renderPlayCountListOnly(d) {
      const $list = shadow.getElementById('pc-list-area');
      if (!$list) return;
      const allRecs = d && d.newRecords ? (d.allRecords || d.newRecords.concat(d.oldRecords)) : [];
      const b15Keys = new Set(
        d && d.newRecords ? d.newRecords.slice(0, d.newTopCount).map((r) => getRecordKey(r)) : []
      );
      const b35Keys = new Set(
        d && d.oldRecords ? d.oldRecords.slice(0, d.oldTopCount).map((r) => getRecordKey(r)) : []
      );

      const q = state.pcSearch.trim().toLowerCase();
      const matched = [];
      for (const r of allRecs) {
        const entry = getPlayCountEntry(r);
        if (!entry) continue;
        const k = getRecordKey(r);
        if (state.pcScope === 'b50' && !b15Keys.has(k) && !b35Keys.has(k)) continue;
        if (state.pcScope === 'new' && !b15Keys.has(k)) continue;
        if (state.pcScope === 'old' && !b35Keys.has(k)) continue;
        if (state.pcDiffFilter !== 'all' && String(r.difficulty) !== state.pcDiffFilter) continue;
        if (q && !matchesSongQuery(r, q, state.dxrMeta)) continue;
        matched.push({ ...r, pc: entry[0], lastPlayed: entry[1] || '', _key: k });
      }

      if (state.pcSort === 'asc') {
        matched.sort((a, b) => a.pc - b.pc || b.level - a.level || a.achievement - b.achievement);
      } else if (state.pcSort === 'recent') {
        matched.sort((a, b) => b.lastPlayed.localeCompare(a.lastPlayed) || b.pc - a.pc);
      } else {
        matched.sort((a, b) => b.pc - a.pc || b.achievement - a.achievement);
      }

      if (!matched.length) {
        $list.innerHTML = `<div class="empty" style="padding:26px 14px">
          <h3>${q ? '搜尋唔到符合條件嘅譜面' : '暫時未有遊玩次數資料'}</h3>
          <p>${q ? '試下改短搜尋字或者切回「全部已讀」。' : '撳上面「⚡ 抓 B50」或者「🔥 抓 13+」一次之後，日常打完機都會自動跟住差量累加，唔使再重掃！'}</p>
        </div>`;
        return;
      }

      const maxPc = matched.reduce((m, r) => (r.pc > m ? r.pc : m), 1);
      const totalPlays = matched.reduce((s, r) => s + r.pc, 0);
      const avgPlays = totalPlays / matched.length;
      const shown = matched.slice(0, 150);

      const cardsHtml = shown
        .map((r, i) => {
          displayedRecordsMap.set(r._key, r);
          const color = DIFF_COLORS[r.difficulty] || '#a855f7';
          const tier = getPlayCountTier(r.pc);
          const pct = maxPc > 0 ? Math.max(4, Math.min(100, (r.pc / maxPc) * 100)) : 0;
          const ctBadge = `<span class="badge ${r.chartType === ChartType.DX ? 'badge-dx' : 'badge-std'}">${esc(getChartTypeName(r.chartType))}</span>`;
          const fcapBadge = r.fcap
            ? `<span class="badge ${r.fcap.includes('AP') ? 'badge-ap' : 'badge-fc'}">${esc(r.fcap)}</span>`
            : '';
          return `<div class="pc-card" role="button" tabindex="0" data-detail-key="${esc(r._key)}" style="--diff-color:${color}" title="點擊睇譜面詳情（${esc(r.songName)}）">
            <div class="pc-rank">#${i + 1}</div>
            ${renderCoverHtml(r, true)}
            <div class="pc-main">
              <div class="pc-title">${esc(r.songName)}</div>
              <div class="pc-sub" style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
                ${ctBadge}
                <span style="color:${color};font-weight:800">${esc(DIFF_SHORT[r.difficulty])}</span>
                <span>${r.level.toFixed(1)}${r.isEstimated ? '~' : ''}</span>
                <span>· ${r.achievement.toFixed(2)}%</span>
                ${fcapBadge}
              </div>
              <div class="pc-sub">${r.lastPlayed ? `最後：${esc(r.lastPlayed)}` : '未有最後遊玩時間'}</div>
              <div class="pc-bar-track"><div class="pc-bar-fill" style="width:${pct.toFixed(1)}%;background:${tier.bg}"></div></div>
            </div>
            <div class="pc-pill" style="background:${tier.bg};color:${tier.fg}">${r.pc}<small>次</small></div>
          </div>`;
        })
        .join('');

      const capNote =
        matched.length > 150
          ? `<div class="meta" style="text-align:center;margin-top:10px">為保持流暢只顯示前 150 張（目前共 ${matched.length} 張），可使用篩選／搜尋收窄範圍。</div>`
          : '';
      $list.innerHTML =
        `<div class="meta" style="margin-bottom:8px">目前顯示 <b>${matched.length}</b> 張譜面 · 小計 <b>${totalPlays}</b> 次 · 平均 <b>${avgPlays.toFixed(1)}</b> 次／張 · 最高 <b>${maxPc}</b> 次</div>` +
        `<div class="pc-list">${cardsHtml}</div>` +
        capNote;
    }

    function renderPlayCountsTab($res, d) {
      if (state.mode === 'friend') {
        $res.innerHTML = `<div class="empty" style="padding:28px 14px">
          <h3>好友模式唔支援讀取遊玩次數</h3>
          <p>maimai DX NET 只容許你睇自己帳號每首歌嘅 PLAY COUNT。</p>
          <button type="button" class="btn btn-primary" id="btn-pc-back-self">← 返回自己 B50</button>
        </div>`;
        const b = shadow.getElementById('btn-pc-back-self');
        if (b) {
          b.onclick = () => {
            state.mode = 'self';
            state.tab = 'plays';
            state.navScreen = 'page';
            state.navAnim = 'page-in';
            render();
          };
        }
        return;
      }

      const allRecs = d && d.newRecords ? (d.allRecords || d.newRecords.concat(d.oldRecords)) : [];
      const totalWithIdx = allRecs.filter((r) => Boolean(r.idx)).length;
      const b50Queue = buildPlayCountQueue('b50');
      const b50ForceQueue = buildPlayCountQueue('b50_force');
      const highQueue = buildPlayCountQueue('13plus');
      const allQueue = buildPlayCountQueue('all');

      let matchedCount = 0;
      let totalPlays = 0;
      let maxPc = 0;
      for (const r of allRecs) {
        const e = getPlayCountEntry(r);
        if (!e) continue;
        matchedCount++;
        totalPlays += e[0];
        if (e[0] > maxPc) maxPc = e[0];
      }
      const avgPc = matchedCount ? (totalPlays / matchedCount).toFixed(1) : '0.0';

      const noIdxAlert =
        !totalWithIdx && allRecs.length
          ? `<div class="alert alert-warn" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <span>你嘅本地快取係舊版格式（未包含歌曲 ID），需要全量擷取一次成績先可以讀取每首歌嘅遊玩次數。</span>
              <button type="button" class="btn btn-primary" id="btn-pc-refetch-scores" ${state.loading ? 'disabled' : ''}>↻ 全量擷取成績</button>
            </div>`
          : '';

      const progHtml = state.pcScanning
        ? `<div class="progress-box">
            <div class="progress-top">
              <span id="pc-prog-label">${esc(state.pcProgressText || '準備中...')}</span>
              <span id="pc-prog-pct">${Math.round(state.pcProgressPct)}%</span>
            </div>
            <div class="progress-track"><div class="progress-fill" id="pc-prog-fill" style="width:${state.pcProgressPct}%"></div></div>
          </div>`
        : '';

      $res.innerHTML = `
        <div class="section-head">
          <span class="section-title">🎯 歌曲遊玩次數排行（最多／最少）</span>
          <span class="meta">已快取 ${Object.keys(state.playCounts.byIdx || {}).length} 首曲頁</span>
        </div>
        <div class="stats-grid">
          <div class="stat-card highlight">
            <div class="stat-label">已讀總遊玩次數</div>
            <div class="stat-val">${totalPlays}</div>
            <div class="stat-sub">單譜平均 ${avgPc} 次</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">已收錄譜面</div>
            <div class="stat-val">${matchedCount}</div>
            <div class="stat-sub">共 ${allRecs.length} 張已玩</div>
          </div>
          <div class="stat-card">
            <div class="stat-label">單譜最高</div>
            <div class="stat-val">${maxPc}</div>
            <div class="stat-sub">打新機自動差量 +1</div>
          </div>
        </div>
        ${noIdxAlert}
        ${state.pcError ? `<div class="alert alert-err">⚠️ ${esc(state.pcError)}</div>` : ''}
        ${progHtml}
        <div class="pc-scan-bar">
          ${state.pcScanning
            ? `<button type="button" class="btn btn-danger" id="btn-pc-stop">⏹ 暫停並儲存進度</button>`
            : `<button type="button" class="btn btn-primary" id="btn-pc-scan-b50" ${!totalWithIdx || !b50Queue.length ? 'disabled' : ''}>⚡ 抓 B50${b50Queue.length ? ` (${b50Queue.length} 首)` : ' (已齊)'}</button>
               <button type="button" class="btn" id="btn-pc-scan-13" ${!totalWithIdx || !highQueue.length ? 'disabled' : ''}>🔥 抓 13+${highQueue.length ? ` (${highQueue.length} 首)` : ' (已齊)'}</button>
               <button type="button" class="btn" id="btn-pc-scan-all" ${!totalWithIdx || !allQueue.length ? 'disabled' : ''}>📚 續掃全部${allQueue.length ? ` (${allQueue.length} 首)` : ' (已齊)'}</button>
               ${b50ForceQueue.length && !b50Queue.length ? `<button type="button" class="btn" id="btn-pc-rescan-b50">↻ 重抓 B50</button>` : ''}`}
        </div>
        <div class="meta" style="margin-bottom:8px">打完機瀏覽「最近遊玩紀錄」或按「⚡ 極速更新」會自動將已知曲目遊玩次數 +1；打開單曲詳情頁亦會零請求順手同步全難度次數。</div>
        <div class="toolbar" style="margin-top:4px">
          <div class="filters">
            <input type="text" id="inp-pc-search" placeholder="搜尋歌名/別名..." value="${esc(state.pcSearch)}" style="width:150px" />
            <select id="sel-pc-sort">
              <option value="desc" ${state.pcSort === 'desc' ? 'selected' : ''}>玩得最多 ↓</option>
              <option value="asc" ${state.pcSort === 'asc' ? 'selected' : ''}>玩得最少 ↑</option>
              <option value="recent" ${state.pcSort === 'recent' ? 'selected' : ''}>最後遊玩 ↓</option>
            </select>
            <select id="sel-pc-scope">
              <option value="all" ${state.pcScope === 'all' ? 'selected' : ''}>全部已讀</option>
              <option value="b50" ${state.pcScope === 'b50' ? 'selected' : ''}>只睇 B50</option>
              <option value="new" ${state.pcScope === 'new' ? 'selected' : ''}>只睇 B15</option>
              <option value="old" ${state.pcScope === 'old' ? 'selected' : ''}>只睇 B35</option>
            </select>
            <select id="sel-pc-diff">
              <option value="all" ${state.pcDiffFilter === 'all' ? 'selected' : ''}>全部難度</option>
              ${[0, 1, 2, 3, 4].map((df) => `<option value="${df}" ${state.pcDiffFilter === String(df) ? 'selected' : ''}>${DIFF_TEXT[df]}</option>`).join('')}
            </select>
          </div>
        </div>
        <div id="pc-list-area"></div>
      `;

      renderPlayCountListOnly(d);

      const refBtn = shadow.getElementById('btn-pc-refetch-scores');
      if (refBtn) refBtn.onclick = () => runFullFetch({ forceFull: true });
      const stopBtn = shadow.getElementById('btn-pc-stop');
      if (stopBtn) stopBtn.onclick = () => { state.pcAbort = true; stopBtn.disabled = true; stopBtn.textContent = '暫停中...'; };
      const b50Btn = shadow.getElementById('btn-pc-scan-b50');
      if (b50Btn) b50Btn.onclick = () => runPlayCountScan('b50');
      const b50ReBtn = shadow.getElementById('btn-pc-rescan-b50');
      if (b50ReBtn) b50ReBtn.onclick = () => runPlayCountScan('b50_force');
      const hBtn = shadow.getElementById('btn-pc-scan-13');
      if (hBtn) hBtn.onclick = () => runPlayCountScan('13plus');
      const aBtn = shadow.getElementById('btn-pc-scan-all');
      if (aBtn) aBtn.onclick = () => runPlayCountScan('all');

      const $ps = shadow.getElementById('sel-pc-sort');
      if ($ps) $ps.onchange = (e) => { state.pcSort = e.target.value; renderPlayCountListOnly(d); };
      const $psc = shadow.getElementById('sel-pc-scope');
      if ($psc) $psc.onchange = (e) => { state.pcScope = e.target.value; renderPlayCountListOnly(d); };
      const $pd = shadow.getElementById('sel-pc-diff');
      if ($pd) $pd.onchange = (e) => { state.pcDiffFilter = e.target.value; renderPlayCountListOnly(d); };
      const $pi = shadow.getElementById('inp-pc-search');
      if ($pi) {
        let composing = false;
        $pi.addEventListener('compositionstart', () => { composing = true; });
        $pi.addEventListener('compositionend', (e) => {
          composing = false;
          state.pcSearch = e.target.value;
          renderPlayCountListOnly(d);
        });
        $pi.addEventListener('input', (e) => {
          if (composing) return;
          state.pcSearch = e.target.value;
          renderPlayCountListOnly(d);
        });
      }
    }

    function renderArcadeListOnly() {
      const $list = shadow.getElementById('arcade-list-area');
      if (!$list) return;
      if (state.arcadesLoading) {
        $list.innerHTML = '<div style="padding:26px;text-align:center;color:#94a3b8;font-size:13px;">正在下載預編譯 maimai 機舖資料...</div>';
        return;
      }
      if (!Array.isArray(state.arcadesList) || !state.arcadesList.length) {
        $list.innerHTML = `<div class="empty" style="padding:26px 14px">
          <h3>尚未載入機舖資料</h3>
          <p>${state.arcadesError ? esc(state.arcadesError) : '點擊上方「↻ 更新機舖」即可下載最新機舖位置與機台數量。'}</p>
        </div>`;
        return;
      }

      const q = state.arcadeSearch.trim().toLowerCase();
      const country = state.arcadeCountry;
      let filtered = state.arcadesList.filter((v) => {
        if (country !== 'ALL' && v.c !== country) return false;
        if (q && !v._searchHay.includes(q)) return false;
        return true;
      });

      if (state.userCoords) {
        const { lat, lng } = state.userCoords;
        filtered = filtered.map((v) => ({
          ...v,
          _dist:
            typeof v.la === 'number' && typeof v.lo === 'number'
              ? haversineKm(lat, lng, v.la, v.lo)
              : Infinity,
        }));
        filtered.sort((a, b) => a._dist - b._dist || (b.m || 0) - (a.m || 0));
      } else {
        filtered = filtered.slice().sort((a, b) => (b.m || 0) - (a.m || 0) || a._loc.displayName.localeCompare(b._loc.displayName));
      }

      const totalMachines = filtered.reduce((acc, v) => acc + (v.m || 0), 0);
      const shown = filtered.slice(0, 100);
      const cardsHtml = shown
        .map((v) => {
          const loc = v._loc;
          const hasCoords = typeof v.la === 'number' && typeof v.lo === 'number';
          const appleUrl = hasCoords
            ? `https://maps.apple.com/?q=${encodeURIComponent(loc.displayName)}&ll=${v.la},${v.lo}`
            : `https://maps.apple.com/?q=${encodeURIComponent(`${v.n} ${v.a}`)}`;
          const googleUrl = hasCoords
            ? `https://www.google.com/maps/search/?api=1&query=${v.la},${v.lo}`
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.n} ${v.a}`)}`;
          const distBadge =
            typeof v._dist === 'number' && Number.isFinite(v._dist)
              ? `<span class="badge badge-dist">${v._dist < 1 ? `${Math.round(v._dist * 1000)} m` : `${v._dist.toFixed(1)} km`}</span>`
              : '';
          return `<div class="arcade-card">
            <div class="arcade-name">${esc(loc.displayName)}</div>
            ${loc.subEnName ? `<div class="arcade-en">${esc(loc.subEnName)}</div>` : ''}
            <div class="arcade-badges">
              ${v.m ? `<span class="badge badge-cnt">${v.m} 台</span>` : ''}
              ${distBadge}
              ${v.rg ? `<span class="badge badge-reg">${esc(v.rg)}</span>` : ''}
              ${loc.displayRegion ? `<span class="badge" style="background:#0f172a;color:#cbd5e1;border:1px solid #334155">${esc(loc.displayRegion)}</span>` : ''}
              ${country === 'ALL' ? `<span class="badge" style="background:#0f172a;color:#94a3b8;border:1px solid #334155">${esc(v.c)}</span>` : ''}
            </div>
            ${loc.displayAddr ? `<div class="arcade-addr">${esc(loc.displayAddr)}</div>` : ''}
            <div class="arcade-links">
              <a class="arcade-link" href="${esc(appleUrl)}" target="_blank" rel="noopener noreferrer">Apple Maps ↗</a>
              <a class="arcade-link" href="${esc(googleUrl)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>
              ${v.t ? `<span class="meta" style="margin-left:auto;align-self:center;font-size:10.5px">${esc(v.t)}</span>` : ''}
            </div>
          </div>`;
        })
        .join('');

      const sortNote = state.userCoords
        ? state.userCoords.label && state.userCoords.label !== '目前位置'
          ? ` · 已按距離「${esc(state.userCoords.label)}」排序`
          : ' · 已按 GPS 距離排序'
        : ' · 預設按機台數排序';
      const summary = `<div class="meta" style="margin-bottom:8px">找到 <b>${filtered.length}</b> 間機舖${totalMachines ? ` · 共約 <b>${totalMachines}</b> 台` : ''}${state.arcadesFetchedAt ? ` · 快取時間：${esc(formatTime(state.arcadesFetchedAt))}` : ''}${sortNote}</div>`;
      const capNote =
        filtered.length > 100
          ? `<div class="meta" style="text-align:center;margin-top:10px">為保持流暢只顯示前 100 間（目前共 ${filtered.length} 間），請輸入地區/店名縮小範圍。</div>`
          : '';
      $list.innerHTML = summary + (shown.length ? `<div class="arcades-grid">${cardsHtml}</div>` : '<div class="empty" style="padding:20px">找不到符合條件嘅機舖。</div>') + capNote;
    }

    function renderArcadesTab($res) {
      const counts = {};
      if (Array.isArray(state.arcadesList)) {
        for (const v of state.arcadesList) {
          counts[v.c] = (counts[v.c] || 0) + 1;
        }
      }
      const extraCodes = Object.keys(counts)
        .filter((c) => !COUNTRY_PRIORITY.includes(c))
        .sort((a, b) => counts[b] - counts[a]);
      const allCodes = COUNTRY_PRIORITY.filter((c) => !state.arcadesList || counts[c]).concat(extraCodes);

      const opts = allCodes
        .map(
          (c) =>
            `<option value="${esc(c)}" ${state.arcadeCountry === c ? 'selected' : ''}>${esc(COUNTRY_LABELS[c] || c)}${counts[c] ? ` (${counts[c]})` : ''}</option>`
        )
        .concat([
          `<option value="ALL" ${state.arcadeCountry === 'ALL' ? 'selected' : ''}>${esc(COUNTRY_LABELS.ALL)}${state.arcadesList ? ` (${state.arcadesList.length})` : ''}</option>`,
        ])
        .join('');

      const hkRefSelect =
        state.arcadeCountry === 'HK'
          ? `<select id="sel-hk-ref" title="Safari 室內或 Mac 定位唔到時，可直接揀出發地區計距離">
              <option value="">選擇香港地區計距離...</option>
              ${HK_REF_POINTS.map(
                ([label], i) =>
                  `<option value="${i}" ${state.userCoords?.label === label ? 'selected' : ''}>由 ${esc(label)} 出發</option>`
              ).join('')}
            </select>`
          : '';

      $res.innerHTML = `
        <div class="section-head">
          <span class="section-title">📍 附近 maimai DX 機舖（香港中文 / 日本日文）</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn btn-primary" id="btn-arcade-gps" ${state.gpsLoading ? 'disabled' : ''}>${state.gpsLoading ? '定位中...' : state.userCoords?.label === '目前位置' ? '📍 重新定位' : '📍 GPS 定位排序'}</button>
            <button type="button" class="btn" id="btn-arcade-refresh" ${state.arcadesLoading ? 'disabled' : ''}>${state.arcadesLoading ? '載入中...' : '↻ 更新機舖'}</button>
          </div>
        </div>
        ${state.arcadesError ? `<div class="alert alert-err">⚠️ ${esc(state.arcadesError)}</div>` : ''}
        <div class="toolbar" style="margin-top:8px">
          <div class="filters">
            <select id="sel-arcade-country">${opts}</select>
            ${hkRefSelect}
            <input type="text" id="inp-arcade-search" placeholder="搜尋中文/英文店名或地址..." value="${esc(state.arcadeSearch)}" style="width:210px" />
          </div>
        </div>
        <div id="arcade-list-area"></div>
      `;

      renderArcadeListOnly();

      shadow.getElementById('btn-arcade-gps').onclick = requestUserLocation;
      shadow.getElementById('btn-arcade-refresh').onclick = () => ensureArcades(true);
      shadow.getElementById('sel-arcade-country').onchange = (e) => {
        state.arcadeCountry = e.target.value;
        savePrefs({ arcadeCountry: state.arcadeCountry });
        renderArcadesTab($res);
      };
      const $hkRef = shadow.getElementById('sel-hk-ref');
      if ($hkRef) {
        $hkRef.onchange = (e) => {
          const val = e.target.value;
          if (val === '') {
            if (state.userCoords?.label !== '目前位置') state.userCoords = null;
          } else {
            const pt = HK_REF_POINTS[parseInt(val, 10)];
            if (pt) {
              state.userCoords = { lat: pt[1], lng: pt[2], label: pt[0] };
              state.arcadesError = '';
              showToast(`已按距離「${pt[0]}」排序`);
            }
          }
          renderArcadeListOnly();
        };
      }
      const $as = shadow.getElementById('inp-arcade-search');
      if ($as) {
        let composing = false;
        $as.addEventListener('compositionstart', () => { composing = true; });
        $as.addEventListener('compositionend', (e) => {
          composing = false;
          state.arcadeSearch = e.target.value;
          renderArcadeListOnly();
        });
        $as.addEventListener('input', (e) => {
          if (composing) return;
          state.arcadeSearch = e.target.value;
          renderArcadeListOnly();
        });
      }
    }

    function renderResults() {
      const $res = shadow.getElementById('results-area');
      if (!$res) return;
      displayedRecordsMap.clear();

      if (state.tab === 'arcades') {
        renderArcadesTab($res);
        return;
      }

      if (state.tab === 'plays') {
        const d = state.mode === 'friend' && Boolean(state.selectedFriend) ? state.friendRatingData : state.ratingData;
        renderPlayCountsTab($res, d);
        return;
      }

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

      if (state.tab === 'stats') {
        renderStatsTab($res, d);
        return;
      }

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
              : (d.allRecords || d.newRecords.concat(d.oldRecords));
        const list = filterAndSort(src, false);
        if (state.viewMode === 'cards') {
          out.push(
            `<div class="cards-grid">${list.slice(0, 200).map((r, i) => renderCard(r, r.rankNo || i + 1, true)).join('')}</div>` +
              (list.length > 200 ? `<div style="text-align:center;color:#94a3b8;font-size:12px;margin-top:10px">卡片模式最多顯示前 200 首（目前共 ${list.length} 首），可使用搜尋或轉用表格模式分頁瀏覽全部。</div>` : '')
          );
        } else {
          const total = list.length;
          const pageSize = Math.max(25, state.tablePageSize || 100);
          const totalPages = Math.max(1, Math.ceil(total / pageSize));
          const page = Math.min(Math.max(1, state.tablePage || 1), totalPages);
          state.tablePage = page;
          const hasExtendedRange =
            !state.tableShowAll && state.tableRangeStart !== null && state.tableRangeEnd !== null;
          const start = state.tableShowAll
            ? 0
            : hasExtendedRange
              ? Math.min(Math.max(0, state.tableRangeStart), Math.max(0, total - 1))
              : (page - 1) * pageSize;
          const end = state.tableShowAll
            ? total
            : hasExtendedRange
              ? Math.min(total, Math.max(start + pageSize, state.tableRangeEnd))
              : Math.min(total, start + pageSize);
          const visible = list.slice(start, end);
          out.push(renderTable(visible, false, start));
          if (total > pageSize || hasExtendedRange) {
            out.push(`<div class="pager-bar" id="tbl-pager">
              <span class="meta">顯示第 <b>${start + 1}–${end}</b> / 共 <b>${total}</b> 張</span>
              ${state.tableShowAll
                ? `<button type="button" class="btn" id="btn-tbl-collapse">回到分頁（每頁 ${pageSize}）</button>`
                : hasExtendedRange
                  ? `${end < total ? `<button type="button" class="btn" id="btn-tbl-more" data-start="${start}" data-end="${end}" data-total="${total}">載入更多 (+100)</button>` : ''}
                     ${end < total ? `<button type="button" class="btn" id="btn-tbl-all">顯示全部 (${total})</button>` : ''}
                     <button type="button" class="btn" id="btn-tbl-collapse">回到分頁（每頁 ${pageSize}）</button>`
                  : `<button type="button" class="btn" id="btn-tbl-prev" ${page <= 1 ? 'disabled' : ''}>‹ 上一頁</button>
                     <span class="meta">第 <b>${page}</b> / ${totalPages} 頁</span>
                     <button type="button" class="btn" id="btn-tbl-next" ${page >= totalPages ? 'disabled' : ''}>下一頁 ›</button>
                     ${end < total ? `<button type="button" class="btn" id="btn-tbl-more" data-start="${start}" data-end="${end}" data-total="${total}">載入更多 (+100)</button>` : ''}
                     <button type="button" class="btn" id="btn-tbl-all">顯示全部 (${total})</button>`}
            </div>`);
          }
        }
      } else if (state.tab === 'suggest') {
        const sortSug = (arr) =>
          filterAndSort(arr, true).sort(
            (a, b) =>
              b.target.delta / b.target.cost - a.target.delta / a.target.cost ||
              b.target.delta - a.target.delta ||
              b.level - a.level
          );
        const filterAndSortUnplayed = (arr) => {
          const q = state.search.trim().toLowerCase();
          const df = state.diffFilter;
          const filtered = (arr || []).filter((r) => {
            if (df !== 'all' && String(r.difficulty) !== df) return false;
            if (q && !matchesSongQuery(r, q, state.dxrMeta)) return false;
            return true;
          });
          if (state.unplayedSort === 'potential') {
            filtered.sort((a, b) => b.maxDelta - a.maxDelta || a.level - b.level || a.difficulty - b.difficulty);
          } else {
            filtered.sort((a, b) => a.level - b.level || b.maxDelta - a.maxDelta || a.difficulty - b.difficulty);
          }
          return filtered;
        };
        const showPlayed = state.suggestMode === 'played' || state.suggestMode === 'both';
        const showUnplayed = state.suggestMode === 'unplayed' || state.suggestMode === 'both';
        const newSug = showPlayed ? sortSug(d.newCandidates || []) : [];
        const oldSug = showPlayed ? sortSug(d.oldCandidates || []) : [];
        // 必須先對完整未玩候選池篩選及排序，最後才 slice(0, 60) 顯示
        const newUnplayedAll = showUnplayed ? filterAndSortUnplayed(d.unplayedNewCandidates || []) : [];
        const oldUnplayedAll = showUnplayed ? filterAndSortUnplayed(d.unplayedOldCandidates || []) : [];
        const newUnplayed = newUnplayedAll.slice(0, 60);
        const oldUnplayed = oldUnplayedAll.slice(0, 60);
        const newFloor = typeof d.newFloor === 'number' ? d.newFloor : 0;
        const oldFloor = typeof d.oldFloor === 'number' ? d.oldFloor : 0;
        const playedCnt = showPlayed ? newSug.length + oldSug.length : (d.newCandidates.length + d.oldCandidates.length);
        const unplayedCnt = showUnplayed ? newUnplayedAll.length + oldUnplayedAll.length : '推薦';
        const modeDefs = [
          { id: 'played', icon: '🎯', label: `已玩 (${playedCnt})` },
          { id: 'both', icon: '✨', label: '一齊顯示' },
          { id: 'unplayed', icon: '🆕', label: `未玩 (${unplayedCnt})` },
        ];
        if (!modeDefs.some((m) => m.id === state.suggestMode)) state.suggestMode = 'both';
        const sugIdx = modeDefs.findIndex((m) => m.id === state.suggestMode);

        out.push(`<div class="seg-track sug-seg" id="sug-seg" style="--seg-count:3;--seg-idx:${sugIdx};--seg-active-bg:linear-gradient(135deg,rgba(16,185,129,0.28),rgba(56,189,248,0.24));--seg-active-border:rgba(52,211,153,0.72)">
          <div class="seg-indicator" id="sug-seg-ind"></div>
          ${modeDefs
            .map(
              (m) => `<button type="button" class="seg-btn row-btn ${state.suggestMode === m.id ? 'active' : ''}" data-sug-mode="${m.id}">
                <span class="seg-ico" aria-hidden="true">${m.icon}</span>
                <span class="seg-lbl">${esc(m.label)}</span>
              </button>`
            )
            .join('')}
        </div>`);

        if (showUnplayed) {
          out.push(`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:-4px 0 10px">
            <span class="meta">未玩門檻：B15 &gt; <b>${newFloor} R</b> · B35 &gt; <b>${oldFloor} R</b>${newFloor === 0 || oldFloor === 0 ? '（未滿榜按潛力排序）' : ''}</span>
            <label class="meta" style="display:inline-flex;align-items:center;gap:6px">未玩排序
              <select id="sel-unplayed-sort" aria-label="未玩曲排序">
                <option value="easiest" ${state.unplayedSort === 'easiest' ? 'selected' : ''}>最易定數 ↑</option>
                <option value="potential" ${state.unplayedSort === 'potential' ? 'selected' : ''}>最高潛力 ↓</option>
              </select>
            </label>
          </div>`);
        }

        const contentParts = [];
        if (showPlayed) {
          contentParts.push(`<div class="section-head">
            <span class="section-title">新曲 B15 推分建議（性價比前 25 首）</span>
            <span class="section-sub">已玩歌曲 · 依「升分 ÷ 差距」排序</span>
          </div>`);
          contentParts.push(
            state.viewMode === 'cards'
              ? newSug.length
                ? `<div class="cards-grid">${newSug.map((r, i) => renderSuggestCard(r, r.rankNo || i + 1)).join('')}</div>`
                : '<div style="padding:18px;text-align:center;color:#94a3b8;font-size:12px;">沒有符合條件的已玩歌曲。</div>'
              : renderTable(newSug, true)
          );
          contentParts.push(`<div class="section-head" style="margin-top:16px">
            <span class="section-title">舊曲 B35 推分建議（性價比前 25 首）</span>
            <span class="section-sub">已玩歌曲 · 依「升分 ÷ 差距」排序</span>
          </div>`);
          contentParts.push(
            state.viewMode === 'cards'
              ? oldSug.length
                ? `<div class="cards-grid">${oldSug.map((r, i) => renderSuggestCard(r, r.rankNo || i + 1)).join('')}</div>`
                : '<div style="padding:18px;text-align:center;color:#94a3b8;font-size:12px;">沒有符合條件的已玩歌曲。</div>'
              : renderTable(oldSug, true)
          );
        }

        if (showUnplayed) {
          contentParts.push(`<div class="section-head" style="${showPlayed ? 'margin-top:20px;padding-top:14px;border-top:1px solid rgba(148,163,184,0.2)' : ''}">
            <div>
              <span class="section-title">🆕 未玩過高潛力新曲（B15 推薦）</span>
              <div class="section-sub">SSS+ 可高於目前 B15 門檻 ${newFloor} R（未滿 15 首則門檻 0）· 符合共 ${newUnplayedAll.length} 張${newUnplayedAll.length > newUnplayed.length ? `（顯示前 ${newUnplayed.length} 張）` : ''}</div>
            </div>
          </div>`);
          contentParts.push(
            state.viewMode === 'cards'
              ? newUnplayed.length
                ? `<div class="cards-grid">${newUnplayed.map((r, i) => renderUnplayedCard(r, i + 1)).join('')}</div>`
                : '<div style="padding:16px;text-align:center;color:#94a3b8;font-size:12px;">暫無符合條件嘅未玩新曲（可能已玩齊或高定數曲目已被篩選）。</div>'
              : renderUnplayedTable(newUnplayed)
          );

          contentParts.push(`<div class="section-head" style="margin-top:16px">
            <div>
              <span class="section-title">🆕 未玩過高潛力舊曲（B35 推薦）</span>
              <div class="section-sub">SSS+ 可高於目前 B35 門檻 ${oldFloor} R（未滿 35 首則門檻 0）· 符合共 ${oldUnplayedAll.length} 張${oldUnplayedAll.length > oldUnplayed.length ? `（顯示前 ${oldUnplayed.length} 張）` : ''}</div>
            </div>
          </div>`);
          contentParts.push(
            state.viewMode === 'cards'
              ? oldUnplayed.length
                ? `<div class="cards-grid">${oldUnplayed.map((r, i) => renderUnplayedCard(r, i + 1)).join('')}</div>`
                : '<div style="padding:16px;text-align:center;color:#94a3b8;font-size:12px;">暫無符合條件嘅未玩舊曲。</div>'
              : renderUnplayedTable(oldUnplayed)
          );
        }

        out.push(`<div class="mai-anim-up">${contentParts.join('')}</div>`);
      }
      $res.innerHTML = out.join('');
      const $tblPrev = shadow.getElementById('btn-tbl-prev');
      if ($tblPrev) {
        $tblPrev.onclick = () => {
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          state.tablePage = Math.max(1, (state.tablePage || 1) - 1);
          renderResults();
        };
      }
      const $tblNext = shadow.getElementById('btn-tbl-next');
      if ($tblNext) {
        $tblNext.onclick = () => {
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          state.tablePage = (state.tablePage || 1) + 1;
          renderResults();
        };
      }
      const $tblMore = shadow.getElementById('btn-tbl-more');
      if ($tblMore) {
        $tblMore.onclick = () => {
          const prevScrollTop = $body ? $body.scrollTop : 0;
          const curStart = parseInt($tblMore.dataset?.start || '0', 10);
          const curEnd = parseInt($tblMore.dataset?.end || String(state.tablePageSize || 100), 10);
          const totalRows = parseInt($tblMore.dataset?.total || '0', 10);
          state.tableRangeStart = Number.isNaN(curStart) ? 0 : Math.max(0, curStart);
          const nextEnd = (Number.isNaN(curEnd) ? 100 : curEnd) + 100;
          state.tableRangeEnd = totalRows > 0 ? Math.min(totalRows, nextEnd) : nextEnd;
          state.tableShowAll = false;
          renderResults();
          if ($body && prevScrollTop) $body.scrollTop = prevScrollTop;
        };
      }
      const $tblAll = shadow.getElementById('btn-tbl-all');
      if ($tblAll) {
        $tblAll.onclick = () => {
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          state.tableShowAll = true;
          renderResults();
        };
      }
      const $tblCollapse = shadow.getElementById('btn-tbl-collapse');
      if ($tblCollapse) {
        $tblCollapse.onclick = () => {
          state.tableShowAll = false;
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          state.tablePageSize = 100;
          state.tablePage = 1;
          renderResults();
        };
      }
      if (state.tab === 'suggest') {
        const sugOrder = ['played', 'both', 'unplayed'];
        const curIdx = Math.max(0, sugOrder.indexOf(state.suggestMode));
        const $ind = shadow.getElementById('sug-seg-ind');
        if ($ind && state.prevSuggestModeIdx !== curIdx) {
          animateSegIndicator($ind, state.prevSuggestModeIdx, curIdx);
          state.prevSuggestModeIdx = curIdx;
        }
        $res.querySelectorAll('[data-sug-mode]').forEach((btn) => {
          btn.onclick = () => {
            const next = btn.dataset.sugMode;
            if (next === state.suggestMode) return;
            state.prevSuggestModeIdx = Math.max(0, sugOrder.indexOf(state.suggestMode));
            state.suggestMode = next;
            savePrefs({ suggestMode: next });
            renderResults();
          };
        });
      }
      const $uSort = shadow.getElementById('sel-unplayed-sort');
      if ($uSort) {
        $uSort.onchange = (e) => {
          state.unplayedSort = e.target.value;
          renderResults();
        };
      }
    }

    function renderBody() {
      if (!$body) return;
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
      if (state.pendingPartialSync && !isFriendMode && !state.loading) {
        parts.push(`<div class="alert alert-warn" style="display:flex;flex-direction:column;gap:8px">
          <div><b>已攔截疑似殘缺同步，原有完整快照已保留：</b>${(state.pendingPartialSync.details || []).map((d) => esc(d)).join('；')}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-primary" id="btn-retry-full-sync">↻ 重試全量同步</button>
            <button type="button" class="btn btn-danger" id="btn-override-partial-sync">⚠️ 確認為刪曲／換版，仍覆蓋</button>
          </div>
        </div>`);
      }
      if (state.identityWarning && !isFriendMode && !state.loading && (state.identityStatus === 'unknown' || state.identityStatus === 'needs_confirm' || state.identityStatus === 'mismatch' || state.identityStatus === 'manual')) {
        parts.push(`<div class="alert alert-warn">ℹ️ ${esc(state.identityWarning)}</div>`);
      }
      if (state.playlogGapDetected && !isFriendMode && !state.loading) {
        parts.push(`<div class="alert alert-warn">⚠️ 偵測到最近遊玩紀錄可能超過 50 場斷層，已暫停推進同步游標與遊玩次數累加。請按右上角 ⚙️ →「全量重抓」補齊完整成績。</div>`);
      }
      if (state.hasUnnamedLegacyCache && !isFriendMode && !state.loading) {
        parts.push(`<div class="alert alert-warn">ℹ️ 偵測到舊版未標記玩家名稱嘅快取；為免不同帳號資料混合，請按「全量重抓」建立此帳號嘅獨立快取，或於確認檔案時手動檢視。</div>`);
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

      const needsIdentityGate =
        !isFriendMode &&
        (state.identityStatus === 'unknown' ||
          state.identityStatus === 'needs_confirm' ||
          state.identityStatus === 'mismatch');
      const hasValidData = Boolean(d && d.newRecords) && !needsIdentityGate;
      if (!hasValidData && state.tab !== 'friends' && state.tab !== 'arcades') {
        if (isFriendMode && state.loading) {
          $body.innerHTML = parts.join('');
          bindFriendBanner();
          return;
        }
        const profilesHtml =
          state.availableLocalProfiles && state.availableLocalProfiles.length > 0
            ? `<div style="margin-top:12px;text-align:left;max-width:520px;margin-left:auto;margin-right:auto;background:rgba(15,23,42,0.55);border:1px solid rgba(148,163,184,0.22);border-radius:10px;padding:10px 12px">
                <div class="meta" style="margin-bottom:6px;font-weight:700;color:#cbd5e1">本機已保留嘅玩家資料檔（點擊手動切換／查看）：</div>
                <div style="display:flex;flex-direction:column;gap:6px">
                  ${state.availableLocalProfiles
                    .map(
                      (p) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                        <span class="meta"><b style="color:#f1f5f9">${esc(p.playerName || (p.isLegacy ? '舊版未命名快取' : p.scopeId))}</b> · ${esc(String(p.region || '').toUpperCase())} · ${p.recordCount} 張${p.total !== null ? ` · ${p.total} R` : ''}${p.isManualSlot ? ' · 獨立檔案' : ''}</span>
                        <button type="button" class="btn btn-select-local-profile" data-scope-id="${esc(p.scopeId)}">查看此檔案</button>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>`
            : '';
        if (needsIdentityGate) {
          const confirmBtn =
            state.identityStatus === 'needs_confirm' && state.activePlayerScope
              ? `<button type="button" class="btn btn-primary" id="btn-confirm-identity">✓ 確認係本人並載入</button>
                 <button type="button" class="btn" id="btn-new-local-profile">＋ 建立獨立本機檔案</button>`
              : `<button type="button" class="btn btn-primary" id="btn-fetch-hero" ${state.loading ? 'disabled' : ''}>${state.loading ? '核實中...' : '🔍 核實目前登入並擷取'}</button>`;
          parts.push(`<div class="empty">
            <h3>${state.identityStatus === 'needs_confirm' ? '需要確認同名玩家檔案' : state.identityStatus === 'mismatch' ? '偵測到登入帳號已變更' : '暫未確認目前登入玩家身分'}</h3>
            <p>${esc(state.identityWarning || '為免不同帳號資料混合，請先核實或手動選擇本機玩家檔案。舊資料已安全保留。')}</p>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
              ${confirmBtn}
              <button type="button" class="btn" id="btn-go-friends" ${state.loading ? 'disabled' : ''}>👥 睇好友 B50</button>
              <button type="button" class="btn" id="btn-go-arcades">📍 附近機舖</button>
              <button type="button" class="btn btn-clear-inline" id="btn-clear-cache-empty">🗑 清除本地快取</button>
            </div>
            ${profilesHtml}
            <div style="margin-top:12px">
              <label class="toggle-label" title="停用後不會向 otoge-db / reiwa / DXRating 請求或預載封面圖片">
                <input type="checkbox" id="chk-third-party-covers-empty" ${state.loadThirdPartyCovers ? 'checked' : ''} />
                <span>允許載入第三方封面圖（停用可減少外部請求）</span>
              </label>
            </div>
          </div>`);
        } else if (!isFriendMode && state.rawRecords.length > 0 && !state.error) {
          parts.push(`<div class="empty">
            <h3>正在讀取本地快取並計算 B50...</h3>
            <p>已搵到本地儲存嘅 ${state.rawRecords.length} 張譜面成績，正套用高速定數表重算。</p>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px">
              <button type="button" class="btn btn-clear-inline" id="btn-clear-cache-empty">🗑 清除本地快取</button>
            </div>
          </div>`);
        } else {
          parts.push(`<div class="empty">
            <h3>一鍵喺本頁睇齊你同好友嘅 B50</h3>
            <p>支援零請求自動同步、1 頁差量更新、預編譯高速曲庫同本地封面圖庫，打完機一眨眼睇到最新分數。</p>
            <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
              <button type="button" class="btn btn-primary" id="btn-fetch-hero" ${state.loading ? 'disabled' : ''}>
                ${state.loading ? '擷取中...' : '🚀 開始擷取自己 B50'}
              </button>
              <button type="button" class="btn" id="btn-go-friends" ${state.loading ? 'disabled' : ''}>
                👥 睇好友 B50
              </button>
              <button type="button" class="btn" id="btn-go-arcades">
                📍 附近機舖
              </button>
              <button type="button" class="btn btn-clear-inline" id="btn-clear-cache-empty">
                🗑 清除本地快取
              </button>
            </div>
            ${profilesHtml}
            <div style="margin-top:12px">
              <label class="toggle-label" title="停用後不會向 otoge-db / reiwa / DXRating 請求或預載封面圖片">
                <input type="checkbox" id="chk-third-party-covers-empty" ${state.loadThirdPartyCovers ? 'checked' : ''} />
                <span>允許載入第三方封面圖（停用可減少外部請求）</span>
              </label>
            </div>
          </div>`);
        }
        $body.innerHTML = parts.join('');
        bindFriendBanner();
        const retryFullBtn = shadow.getElementById('btn-retry-full-sync');
        if (retryFullBtn) retryFullBtn.onclick = () => runFullFetch({ forceFull: true });
        const ovPartialBtn = shadow.getElementById('btn-override-partial-sync');
        if (ovPartialBtn) {
          ovPartialBtn.onclick = () => runFullFetch({ forceFull: true, allowPartialOverride: true });
        }
        const confirmIdBtn = shadow.getElementById('btn-confirm-identity');
        if (confirmIdBtn) confirmIdBtn.onclick = () => confirmCurrentIdentityAndLoad(state.activePlayerScope);
        const newSlotBtn = shadow.getElementById('btn-new-local-profile');
        if (newSlotBtn) newSlotBtn.onclick = createNewLocalProfileSlot;
        $body.querySelectorAll('.btn-select-local-profile').forEach((btn) => {
          btn.onclick = () => selectManualLocalProfile(btn.dataset.scopeId);
        });
        const clearEmptyBtn = shadow.getElementById('btn-clear-cache-empty');
        if (clearEmptyBtn) clearEmptyBtn.onclick = clearAllLocalCache;
        const coverEmptyChk = shadow.getElementById('chk-third-party-covers-empty');
        if (coverEmptyChk) {
          coverEmptyChk.onchange = (e) => {
            state.loadThirdPartyCovers = e.target.checked;
            savePrefs({ loadThirdPartyCovers: state.loadThirdPartyCovers });
            if (!state.loadThirdPartyCovers) {
              cancelCoverPrewarm();
              abortActiveThirdPartyCoverRequests();
            }
            renderDbBar();
          };
        }
        const heroBtn = shadow.getElementById('btn-fetch-hero');
        if (heroBtn) heroBtn.onclick = () => runFullFetch({ forceFull: false });
        const goFrBtn = shadow.getElementById('btn-go-friends');
        if (goFrBtn) {
          goFrBtn.onclick = () => {
            state.tab = 'friends';
            state.navScreen = 'page';
            state.navAnim = 'page-in';
            renderBody();
            loadFavoriteFriendsList(false);
          };
        }
        const goArcBtn = shadow.getElementById('btn-go-arcades');
        if (goArcBtn) {
          goArcBtn.onclick = () => {
            state.tab = 'arcades';
            state.navScreen = 'page';
            state.navAnim = 'page-in';
            renderBody();
            ensureArcades(false);
          };
        }
        return;
      }

      if (hasValidData && state.tab !== 'arcades') {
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

      const showFilters =
        hasValidData &&
        state.tab !== 'friends' &&
        state.tab !== 'arcades' &&
        state.tab !== 'stats' &&
        state.tab !== 'plays';
      const navDefs = hasValidData
        ? [
            { id: 'b50', icon: '🏆', label: 'B50 總覽', sub: `${d.total} R`, accent: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)', bgActive: 'rgba(56, 189, 248, 0.24)' },
            { id: 'new', icon: '✨', label: '新曲', sub: `${d.newRecords.length} 首`, accent: '#f472b6', bg: 'rgba(244, 114, 182, 0.14)', bgActive: 'rgba(244, 114, 182, 0.24)' },
            { id: 'old', icon: '📀', label: '舊曲', sub: `${d.oldRecords.length} 首`, accent: '#818cf8', bg: 'rgba(129, 140, 248, 0.14)', bgActive: 'rgba(129, 140, 248, 0.24)' },
            { id: 'all', icon: '📚', label: '全部', sub: `${d.newRecords.length + d.oldRecords.length} 首`, accent: '#a78bfa', bg: 'rgba(167, 139, 250, 0.14)', bgActive: 'rgba(167, 139, 250, 0.24)' },
            { id: 'suggest', icon: '🚀', label: '推分建議', sub: '含未玩推薦', accent: '#34d399', bg: 'rgba(52, 211, 153, 0.14)', bgActive: 'rgba(52, 211, 153, 0.24)' },
            { id: 'stats', icon: '📊', label: '統計', sub: '名牌/完成表', accent: '#fbbf24', bg: 'rgba(251, 191, 36, 0.14)', bgActive: 'rgba(251, 191, 36, 0.24)' },
            { id: 'plays', icon: '🎯', label: '遊玩數', sub: '次數排行', accent: '#fb923c', bg: 'rgba(251, 146, 60, 0.14)', bgActive: 'rgba(251, 146, 60, 0.24)' },
            { id: 'friends', icon: '👥', label: '好友 B50', sub: '最愛好友', accent: '#22d3ee', bg: 'rgba(34, 211, 238, 0.14)', bgActive: 'rgba(34, 211, 238, 0.24)' },
            { id: 'arcades', icon: '📍', label: '機舖', sub: '地圖導航', accent: '#f87171', bg: 'rgba(248, 113, 113, 0.14)', bgActive: 'rgba(248, 113, 113, 0.24)' },
          ]
        : [
            { id: 'friends', icon: '👥', label: '好友 B50', sub: '最愛好友', accent: '#22d3ee', bg: 'rgba(34, 211, 238, 0.14)', bgActive: 'rgba(34, 211, 238, 0.24)' },
            { id: 'arcades', icon: '📍', label: '機舖', sub: '地圖導航', accent: '#f87171', bg: 'rgba(248, 113, 113, 0.14)', bgActive: 'rgba(248, 113, 113, 0.24)' },
          ];
      const activeNav = navDefs.find((n) => n.id === state.tab) || navDefs[0];
      const inMenuMode = hasValidData && state.navScreen === 'menu';
      const animClassMenu = state.navAnim === 'menu-in' ? 'mai-anim-left' : state.navAnim === 'pop' ? 'mai-anim-pop' : '';
      const animClassPage = state.navAnim === 'page-in' ? 'mai-anim-right' : '';
      $body.classList.toggle('screen-menu', inMenuMode);
      $body.classList.toggle('screen-page', hasValidData && !inMenuMode);

      parts.push(`<div class="toolbar">
        ${hasValidData ? `<div class="nav-head ${animClassMenu}">
          <span class="nav-current">功能選單</span>
          <span class="meta">點選格仔進入該頁面</span>
        </div>
        <div class="page-bar ${animClassPage}">
          <button type="button" class="page-back-btn" id="btn-nav-back">‹ 主選單</button>
          <div class="page-bar-title">
            <span class="page-bar-ico" style="--tab-bg:${activeNav.bg}" aria-hidden="true">${activeNav.icon}</span>
            <span>${esc(activeNav.label)}</span>
          </div>
          <span class="page-bar-sub">${esc(activeNav.sub)}</span>
        </div>` : ''}
        <div class="tabs ${hasValidData ? '' : 'two-up'} ${animClassMenu}">
          ${navDefs
            .map(
              (n, i) => `<button type="button" class="tab ${state.tab === n.id ? 'active' : ''}${state.navAnim === 'menu-in' ? ' tile-stagger' : ''}" data-tab="${n.id}" style="--i:${i};--tab-accent:${n.accent};--tab-bg:${n.bg};--tab-bg-active:${n.bgActive}">
                <span class="tab-ico" aria-hidden="true">${n.icon}</span>
                <span class="tab-lbl">${esc(n.label)}</span>
                <span class="tab-sub">${esc(n.sub)}</span>
              </button>`
            )
            .join('')}
        </div>
        ${showFilters ? `<div class="filters ${animClassPage}">
          <input type="text" id="inp-search" placeholder="搜尋歌名/別名..." value="${esc(state.search)}" style="width:146px" />
          <select id="sel-diff">
            <option value="all" ${state.diffFilter === 'all' ? 'selected' : ''}>全部難度</option>
            ${[0, 1, 2, 3, 4].map((df) => `<option value="${df}" ${state.diffFilter === String(df) ? 'selected' : ''}>${DIFF_TEXT[df]}</option>`).join('')}
          </select>
          ${state.tab !== 'b50' && state.tab !== 'suggest' ? `<select id="sel-sort">
            <option value="rating" ${state.sortBy === 'rating' ? 'selected' : ''}>按 R 值排序</option>
            <option value="level" ${state.sortBy === 'level' ? 'selected' : ''}>按定數排序</option>
            <option value="achv" ${state.sortBy === 'achv' ? 'selected' : ''}>按達成率排序</option>
          </select>` : ''}
          <button type="button" class="btn" id="btn-view">${state.viewMode === 'cards' ? '☰ 表格' : '⊞ 卡片'}</button>
          ${!state.dxrMeta ? `<button type="button" class="btn" id="btn-load-dxr-meta" ${state.dxrMetaLoading ? 'disabled' : ''} title="載入預編譯 DXRating 譜面配置標籤、別名同物量資料">${state.dxrMetaLoading ? '載入標籤中...' : '🏷️ 載入標籤/別名'}</button>` : ''}
        </div>` : ''}
      </div>`);

      parts.push(`<div id="results-area" class="${animClassPage}"></div>`);

      if (hasValidData && state.tab !== 'friends' && state.tab !== 'arcades') {
        parts.push(`<div class="export-row">
          <select id="sel-poster-theme" aria-label="B50 分享圖主題">
            <option value="pastel" ${state.posterTheme === 'pastel' ? 'selected' : ''}>明亮粉彩</option>
            <option value="dark" ${state.posterTheme === 'dark' ? 'selected' : ''}>深色科技</option>
          </select>
          <button type="button" class="btn btn-primary" id="btn-exp-b50-png" ${state.posterGenerating ? 'disabled' : ''}>${state.posterGenerating ? '產生圖片中...' : '🖼️ 匯出 B50 圖'}</button>
          <button type="button" class="btn" id="btn-copy-txt">📋 複製文字版 B50</button>
          <button type="button" class="btn" id="btn-exp-json">⬇ 匯出全部 JSON</button>
          <button type="button" class="btn" id="btn-exp-dxr-top">⬇ 匯出 DXRating.net (B50)</button>
          <button type="button" class="btn" id="btn-exp-dxr-all">⬇ 匯出 DXRating.net (全部)</button>
          <button type="button" class="btn btn-clear-inline" id="btn-clear-cache" style="margin-left:auto">🗑 清除本地快取</button>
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
      state.navAnim = '';
      bindFriendBanner();
      const retryFullBtn2 = shadow.getElementById('btn-retry-full-sync');
      if (retryFullBtn2) retryFullBtn2.onclick = () => runFullFetch({ forceFull: true });
      const ovPartialBtn2 = shadow.getElementById('btn-override-partial-sync');
      if (ovPartialBtn2) {
        ovPartialBtn2.onclick = () => runFullFetch({ forceFull: true, allowPartialOverride: true });
      }
      renderResults();

      const $navBack = shadow.getElementById('btn-nav-back');
      if ($navBack) {
        $navBack.onclick = () => {
          state.navScreen = 'menu';
          state.navAnim = 'menu-in';
          if ($body.scrollTop) $body.scrollTop = 0;
          renderBody();
        };
      }

      $body.querySelectorAll('.tab').forEach((btn) => {
        btn.onclick = () => {
          state.tab = btn.dataset.tab;
          state.tablePage = 1;
          state.tableShowAll = false;
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          state.navScreen = 'page';
          state.navAnim = 'page-in';
          if ($body.scrollTop) $body.scrollTop = 0;
          renderBody();
          if (state.tab === 'friends') {
            loadFavoriteFriendsList(false);
          } else if (state.tab === 'arcades') {
            ensureArcades(false);
          }
        };
      });

      const $loadMetaBtn = shadow.getElementById('btn-load-dxr-meta');
      if ($loadMetaBtn) {
        $loadMetaBtn.onclick = () => {
          $loadMetaBtn.disabled = true;
          $loadMetaBtn.textContent = '載入標籤中...';
          ensureDxrMeta(false).finally(() => renderBody());
        };
      }

      const $search = shadow.getElementById('inp-search');
      if ($search) {
        let composing = false;
        $search.addEventListener('compositionstart', () => { composing = true; });
        $search.addEventListener('compositionend', (e) => {
          composing = false;
          state.search = e.target.value;
          state.tablePage = 1;
          state.tableShowAll = false;
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          renderResults();
        });
        $search.addEventListener('input', (e) => {
          if (composing) return;
          state.search = e.target.value;
          state.tablePage = 1;
          state.tableShowAll = false;
          state.tableRangeStart = null;
          state.tableRangeEnd = null;
          renderResults();
        });
      }
      const $diff = shadow.getElementById('sel-diff');
      if ($diff) $diff.onchange = (e) => { state.diffFilter = e.target.value; state.tablePage = 1; state.tableShowAll = false; state.tableRangeStart = null; state.tableRangeEnd = null; renderResults(); };
      const $sort = shadow.getElementById('sel-sort');
      if ($sort) $sort.onchange = (e) => { state.sortBy = e.target.value; state.tablePage = 1; state.tableShowAll = false; state.tableRangeStart = null; state.tableRangeEnd = null; renderResults(); };
      const $view = shadow.getElementById('btn-view');
      if ($view) {
        $view.onclick = () => {
          state.viewMode = state.viewMode === 'cards' ? 'table' : 'cards';
          savePrefs({ viewMode: state.viewMode });
          $view.textContent = state.viewMode === 'cards' ? '☰ 表格' : '⊞ 卡片';
          renderResults();
        };
      }

      const $posterTheme = shadow.getElementById('sel-poster-theme');
      if ($posterTheme) {
        $posterTheme.onchange = (e) => {
          state.posterTheme = e.target.value;
          savePrefs({ posterTheme: state.posterTheme });
        };
      }
      const $expB50Png = shadow.getElementById('btn-exp-b50-png');
      if ($expB50Png) {
        $expB50Png.onclick = () => triggerB50PosterExport();
      }

      const $copyBtn = shadow.getElementById('btn-copy-txt');
      if ($copyBtn) {
        $copyBtn.onclick = async () => {
          const lines = [];
          const pName = activeProfile?.playerName ? `${activeProfile.playerName} ` : '';
          lines.push(`maimai DX B50 — ${pName}[${state.region.toUpperCase()} / ${getVersionName(state.gameVer)}]`);
          lines.push(
            `總 Rating: ${d.total}${activeProfile?.officialRating ? ` (公式: ${activeProfile.officialRating})` : ''} | B35: ${d.oldSum} | B15: ${d.newSum}`
          );
          lines.push('');
          const fmt = (r, i) => {
            const tag = r.fcap ? ` ${r.fcap}` : '';
            const est = r.isEstimated ? '~' : '';
            return `${String(i + 1).padStart(2, ' ')}. [${getChartTypeName(r.chartType)} ${DIFF_SHORT[r.difficulty]} ${r.level.toFixed(1)}${est}] ${r.songName} — ${r.achievement.toFixed(4)}% (${r.rankTitle}${tag}) → ${r.intRating}${r.apBonus ? ' (+1AP)' : ''}`;
          };
          lines.push(`=== 新曲 B15 (${d.newSum}) ===`);
          d.newRecords.slice(0, d.newTopCount).forEach((r, i) => lines.push(fmt(r, i)));
          lines.push('');
          lines.push(`=== 舊曲 B35 (${d.oldSum}) ===`);
          d.oldRecords.slice(0, d.oldTopCount).forEach((r, i) => lines.push(fmt(r, i)));
          const txt = lines.join('\n');
          const res = await copyTextWithFallback(txt, document, navigator);
          if (res.ok) {
            showToast('已複製 B50 文字版到剪貼簿');
          } else {
            showToast('⚠️ 自動複製失敗（可能受 iOS Safari 限制），請手動拷貝');
            openManualCopyModal(txt);
          }
        };
      }

      const downloadJson = (content, filename) => {
        const blob = new Blob([content], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };

      const $expJson = shadow.getElementById('btn-exp-json');
      if ($expJson) {
        $expJson.onclick = () => {
          const all = (d.allRecords || d.newRecords.concat(d.oldRecords)).map((r) => ({
            songName: r.songName,
            chartType: r.chartType,
            difficulty: r.difficulty,
            achievement: r.achievement,
            genre: r.genre,
            level: r.level,
            isEstimated: r.isEstimated,
            fcap: r.fcap,
            sync: r.sync,
            dxscore: r.dxscore,
            rating: r.intRating,
          }));
          const prefix = isFriendMode ? `maimai-friend-${state.selectedFriend.name}` : 'maimai-scores';
          downloadJson(JSON.stringify(all, null, 2), `${prefix}-${new Date().toISOString().slice(0, 10)}.json`);
          showToast('已匯出全部成績 JSON');
        };
      }

      const exportDxr = (onlyTop) => {
        const list = onlyTop
          ? d.newRecords.slice(0, d.newTopCount).concat(d.oldRecords.slice(0, d.oldTopCount))
          : (d.allRecords || d.newRecords.concat(d.oldRecords));
        const sheets = list.map((r) => ({
          sheetId: getSheetIdForDxRatingNet(r.songName, r.genre, r.chartType, r.difficulty),
          achievementRate: r.achievement,
        }));
        downloadJson(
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
        $clearBtn.onclick = clearAllLocalCache;
      }

      const $applyOv = shadow.getElementById('btn-apply-ov');
      if ($applyOv) {
        $applyOv.onclick = async () => {
          state.error = '';
          state.overridesText = shadow.getElementById('txt-overrides').value || '';
          const ovKey = getScopedStorageKey('overrides', state.activePlayerScope || `legacy_${state.region}`);
          const savedOv = lsSet(ovKey, state.overridesText);
          const appliedCount = parseManualOverrides(state.overridesText).length;
          const recalcOk = await ensureDbAndRecalc(true);
          if (!savedOv) {
            state.error = '手動覆蓋無法寫入 localStorage（僅暫存於目前頁面），請檢查瀏覽器儲存空間。';
            showToast('⚠️ 覆蓋設定寫入失敗');
            if (modalMounted) render();
          } else if (!state.error && recalcOk) {
            showToast(appliedCount ? `已套用 ${appliedCount} 條覆蓋並重算` : '已清除覆蓋並重算');
          }
        };
      }
    }

    function render() {
      if (!modalMounted) return;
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
      const opEpoch = getCacheEpoch();
      injectFriendPageShortcuts();
      // 方案 A：零請求被動擷取當前頁面（閒置時執行，零阻塞）
      try {
        runPassiveCaptureFromCurrentDom();
      } catch (e) {
        console.warn('[B50 Private] passive capture failed:', e);
      }
      if (!isCurrentCacheEpoch(opEpoch) || !state.showPageConstants) return;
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
        const ver = await detectGameVersion(document);
        if (!isCurrentCacheEpoch(opEpoch) || !state.showPageConstants) return;
        state.region = region;
        state.gameVer = ver;
        const dbInfo = await loadSongDatabase(ver, region, null, {
          preferredSource: state.dbSource,
          forceRefresh: false,
          shouldPersist: () => isCurrentCacheEpoch(opEpoch),
          onMetaExtracted: (meta) => onDxrMetaExtracted(meta, opEpoch),
        });
        if (!isCurrentCacheEpoch(opEpoch) || !state.showPageConstants) return;
        applyDbMeta(dbInfo);
        replacePageLevelsWithConstants(dbInfo.db, ver);
      } catch (e) {
        console.warn('[B50 Private] auto page constants failed:', e);
      }
    }

    const MOBILE_VIEWPORT_CONTENT = 'width=device-width,initial-scale=1.0,user-scalable=yes,viewport-fit=cover';
    let viewportOverrideActive = false;
    let originalViewportContent = null;
    let createdViewportMeta = false;
    let originalBodyOverflow = null;
    let viewportGuardTimer = null;

    function shouldOverrideViewport(currentContent) {
      const hasFixedWidth = /(?:^|,)\s*width\s*=\s*\d+/i.test(currentContent || '');
      const minScreenSide = Math.min(window.screen?.width || 9999, window.screen?.height || 9999);
      return hasFixedWidth || minScreenSide <= 600;
    }

    function applyModalViewport() {
      let vpMeta = document.querySelector ? document.querySelector('meta[name="viewport"]') : null;
      const currentContent = vpMeta ? vpMeta.getAttribute('content') || '' : '';
      if (!viewportOverrideActive) {
        if (!shouldOverrideViewport(currentContent)) return;
        viewportOverrideActive = true;
        originalBodyOverflow = document.body?.style ? document.body.style.overflow || '' : '';
        if (document.body?.style) document.body.style.overflow = 'hidden';
        if (vpMeta) {
          originalViewportContent = currentContent;
          createdViewportMeta = false;
        } else if (document.head && document.createElement) {
          vpMeta = document.createElement('meta');
          vpMeta.setAttribute('name', 'viewport');
          document.head.appendChild(vpMeta);
          originalViewportContent = null;
          createdViewportMeta = true;
        }
      }
      if (vpMeta && vpMeta.getAttribute('content') !== MOBILE_VIEWPORT_CONTENT) {
        vpMeta.setAttribute('content', MOBILE_VIEWPORT_CONTENT);
      }
    }

    function restoreModalViewport() {
      if (viewportGuardTimer) {
        clearTimeout(viewportGuardTimer);
        viewportGuardTimer = null;
      }
      if (!viewportOverrideActive) return;
      const vpMeta = document.querySelector ? document.querySelector('meta[name="viewport"]') : null;
      if (vpMeta) {
        if (createdViewportMeta && vpMeta.remove) {
          vpMeta.remove();
        } else if (originalViewportContent !== null) {
          vpMeta.setAttribute('content', originalViewportContent);
        }
      }
      if (document.body?.style && originalBodyOverflow !== null) {
        document.body.style.overflow = originalBodyOverflow;
      }
      viewportOverrideActive = false;
      originalViewportContent = null;
      createdViewportMeta = false;
      originalBodyOverflow = null;
    }

    const onViewportChange = () => {
      if (!state.open || !viewportOverrideActive) return;
      if (viewportGuardTimer) clearTimeout(viewportGuardTimer);
      viewportGuardTimer = setTimeout(() => {
        viewportGuardTimer = null;
        if (state.open) applyModalViewport();
      }, 60);
    };
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('resize', onViewportChange);
      window.addEventListener('orientationchange', onViewportChange);
    }

    async function toggleModal(open) {
      if (open) {
        ensureModalMounted();
      }
      state.open = open;
      if ($backdrop) $backdrop.classList.toggle('open', open);
      if (!open) {
        closePosterPreview();
        closeDetailModal();
        state.navAnim = '';
        restoreModalViewport();
        return;
      }
      state.navScreen = 'menu';
      state.navAnim = 'menu-in';
      applyModalViewport();
      render();
      if (state.rawRecords.length && (!state.ratingData || !state.ratingData.newRecords)) {
        await ensureDbAndRecalc(true);
      } else if (
        state.ratingData &&
        state.ratingData.newRecords &&
        state.identityStatus !== 'needs_confirm' &&
        state.identityStatus !== 'unknown' &&
        state.identityStatus !== 'mismatch'
      ) {
        const opEpoch = getCacheEpoch();
        prewarmB50CoversIdle(state.ratingData, {
          allowThirdParty: state.loadThirdPartyCovers,
          isThirdPartyAllowed: () => Boolean(state.loadThirdPartyCovers),
          isGlobalEpochValid: () => isCurrentCacheEpoch(opEpoch),
        });
      }
    }

    $fab.onclick = () => toggleModal(!state.open);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.posterOpen) {
          closePosterPreview();
        } else if (state.detailRecord) {
          closeDetailModal();
        } else if (state.open) {
          toggleModal(false);
        }
      } else if (e.altKey && (e.key === 'b' || e.key === 'B')) {
        e.preventDefault();
        toggleModal(!state.open);
      }
    });

    updateFab();
    // 方案 B：空閒時執行被動擷取與頁面定數替換，零阻塞首頁載入
    scheduleIdle(initPageEnhancements, 200);
  }
}

})();
