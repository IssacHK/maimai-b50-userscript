// =========================================================================
// 常數與設定（同步自 myjian/mai-tools 架構，最高支援到 MAGiCAL v27）
// =========================================================================

export const USERSCRIPT_VERSION = '2.0.2';
export const ALLOWED_ORIGINS = ['https://maimaidx.jp', 'https://maimaidx-eng.com'];

export const STORAGE_PREFIX = 'mai_b50_private_v1_';
export const BOOT_META_KEY = 'boot_meta_v2';
export const CLEAR_GEN_KEY = 'clear_gen_v1';
export const SYNC_CHANNEL_NAME = 'mai_b50_private_sync_v1';
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 小時
export const PC_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 遊玩次數快取 30 日
export const FETCH_DELAY_MS = 120; // 請求之間留少少間隔，避免短時間狂敲伺服器
export const MAX_AUX_CACHE_BYTES = 1.4 * 1024 * 1024; // 輔助快取上限 ~1.4 MB，避免爆 Safari localStorage 配額

export const REPO_RAW_BASE =
  'https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/data';
export const BUNDLE_SONGS_INTL_URL = `${REPO_RAW_BASE}/songs-intl.v1.json`;
export const BUNDLE_SONGS_JP_URL = `${REPO_RAW_BASE}/songs-jp.v1.json`;
export const BUNDLE_DXR_META_URL = `${REPO_RAW_BASE}/dxr-meta.v1.json`;
export const BUNDLE_ARCADES_URL = `${REPO_RAW_BASE}/arcades.v1.json`;
export const BUNDLE_MANIFEST_URL = `${REPO_RAW_BASE}/manifest.v1.json`;

export const COVER_IDB_NAME = 'mai_b50_cover_cache_v1';
export const COVER_IDB_STORE = 'covers';
export const COVER_IDB_MAX_ENTRIES = 600;
export const COVER_IDB_TTL_MS = 60 * 24 * 60 * 60 * 1000; // 60 日

export const PC_COLOR_TIERS = [
  { min: 41, bg: '#7dd3fc', fg: '#0c2238' },
  { min: 21, bg: '#60a5fa', fg: '#0b1d36' },
  { min: 11, bg: '#818cf8', fg: '#ffffff' },
  { min: 6, bg: '#2dd4bf', fg: '#0b2926' },
  { min: 3, bg: '#cbd5e1', fg: '#0f172a' },
  { min: 0, bg: '#334155', fg: '#e2e8f0' },
];

export const NUM_TOP_NEW = 15;
export const NUM_TOP_OLD = 35;

export const ChartType = { STANDARD: 0, DX: 1, UTAGE: 2 };
export const Difficulty = {
  BASIC: 0,
  ADVANCED: 1,
  EXPERT: 2,
  MASTER: 3,
  ReMASTER: 4,
  UTAGE: 5,
};
export const DIFF_TEXT = ['BASIC', 'ADVANCED', 'EXPERT', 'MASTER', 'Re:MASTER', 'UTAGE'];
export const DIFF_SHORT = ['BAS', 'ADV', 'EXP', 'MAS', 'ReM', 'UTG'];
export const DIFF_KEYS = ['basic', 'advanced', 'expert', 'master', 'remaster'];
export const DIFF_COLORS = ['#22c55e', '#f59e0b', '#ef4444', '#a855f7', '#e879f9', '#ec4899'];

// DX 星星門檻（✦1–✦5 為遊戲內官方標準；✦6/✦7 為社群進階分級）
export const DX_STAR_DEFS = [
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
export const PLATE_PREFIX = {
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
export const COUNTRY_LABELS = {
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
export const COUNTRY_PRIORITY = ['HK', 'TW', 'JP', 'SG', 'MY', 'CN', 'KR', 'US', 'AU', 'PH', 'ID', 'VN'];

// 香港機舖繁體中文名稱與地址對照（整理自 CRITLOG 香港機廳一覽與香港機舖資訊 Wiki；日本保留日文，外國保留英文）
export const HK_ARCADE_ZH = {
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

export const HK_REGION_ZH = {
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
export const HK_REF_POINTS = [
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
export const SELF_SCORE_URLS = [
  [Difficulty.ReMASTER, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=4'],
  [Difficulty.MASTER, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=3'],
  [Difficulty.EXPERT, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=2'],
  [Difficulty.ADVANCED, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=1'],
  [Difficulty.BASIC, '/maimai-mobile/record/musicGenre/search/?genre=99&diff=0'],
];

export const PLAY_HISTORY_PATH = '/maimai-mobile/record/';
export const RATING_TARGET_PATH = '/maimai-mobile/home/ratingTargetMusic/';
export const MUSIC_VERSION_PATH = '/maimai-mobile/record/musicVersion/';
export const HOME_PATH = '/maimai-mobile/home/';
export const FRIEND_LIST_PATH = '/maimai-mobile/friend/';
export const FRIEND_SCORE_URLS = [
  [Difficulty.ReMASTER, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=4&idx='],
  [Difficulty.MASTER, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=3&idx='],
  [Difficulty.EXPERT, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=2&idx='],
  [Difficulty.ADVANCED, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=1&idx='],
  [Difficulty.BASIC, '/maimai-mobile/friend/friendGenreVs/battleStart/?scoreType=2&genre=99&diff=0&idx='],
];
export const JACKET_PNG_BASE = 'https://otoge-db.net/maimai/jacket/';
export const JACKET_WEBP_BASE = 'https://reiwa.f5.si/jackets/maimai/';
export const DXR_COVER_BASE = 'https://shama.dxrating.net/images/cover/v2/';

export const GameVersion = {
  BUDDiES: 21,
  BUDDiES_PLUS: 22,
  PRiSM: 23,
  PRiSM_PLUS: 24,
  CiRCLE: 25,
  CiRCLE_PLUS: 26,
  MAGiCAL: 27,
};

export const VERSION_NAMES = [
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

export const MAGIC_URLS = {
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
export const SUPPORTED_VERSIONS = Object.keys(MAGIC_URLS).map(Number).sort((a, b) => a - b);
export const LATEST_DB_VERSION = SUPPORTED_VERSIONS[SUPPORTED_VERSIONS.length - 1];
export const MAI_TOOLS_BASE_URL = 'https://myjian.github.io/mai-tools';
export const DXRATING_API_URL = 'https://miruku.dxrating.net/api/v1/dxdata';
export const DXRATING_GITHUB_URL =
  'https://raw.githubusercontent.com/gekichumai/dxrating/main/packages/dxdata/dxdata.json';
export const DXRATING_ARCADES_URL = 'https://miruku.dxrating.net/api/v1/arcades/venues';
export const OTOGE_DB_URLS = {
  jp: 'https://raw.githubusercontent.com/zvuc/otoge-db/main/maimai/data/music-ex.json',
  intl: 'https://raw.githubusercontent.com/zvuc/otoge-db/main/maimai/data/music-ex-intl.json',
};
export const SOURCE_LABELS = {
  bundle: '預編譯高速包 (Merged)',
  magic: 'myjian (magic.json)',
  dxrating: 'DXRating v1 API',
  otoge: 'otoge-db',
};

// 與 myjian/mai-tools src/common/rank-functions.ts 完全一致嘅換算係數表
export const RANK_DEFS = [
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
export const RANK_SSS_PLUS = RANK_DEFS[0];

export const FCAP_RANK = {
  FC: 1,
  'FC+': 2,
  AP: 3,
  'AP+': 4,
};

export const SYNC_RANK = {
  SYNC: 1,
  FS: 2,
  'FS+': 3,
  FSD: 4,
  'FSD+': 5,
};
