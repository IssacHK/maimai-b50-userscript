import {
  ALLOWED_ORIGINS,
  CLEAR_GEN_KEY,
  COUNTRY_LABELS,
  COUNTRY_PRIORITY,
  ChartType,
  DIFF_COLORS,
  DIFF_SHORT,
  DIFF_TEXT,
  DX_STAR_DEFS,
  Difficulty,
  FETCH_DELAY_MS,
  FRIEND_LIST_PATH,
  FRIEND_SCORE_URLS,
  GameVersion,
  HK_REF_POINTS,
  HOME_PATH,
  LATEST_DB_VERSION,
  MAGIC_URLS,
  NUM_TOP_NEW,
  NUM_TOP_OLD,
  PC_CACHE_TTL_MS,
  PLAY_HISTORY_PATH,
  RATING_TARGET_PATH,
  SELF_SCORE_URLS,
  SOURCE_LABELS,
  STORAGE_PREFIX,
  SUPPORTED_VERSIONS,
  SYNC_CHANNEL_NAME,
} from './constants.mjs';
import {
  abortActiveThirdPartyCoverRequests,
  cancelCoverPrewarm,
  clearCoverCache,
  createCoverLoadSession,
  prewarmB50CoversIdle,
} from './cover-cache.mjs';
import {
  decorateDxrMetaWithSearchIndex,
  fetchArcadesFast,
  fetchDxrMetaFast,
  loadSongDatabase,
} from './db.mjs';
import {
  mergePlaylogsIntoState,
  mergeScorePageIntoRecords,
  validateFullSyncSnapshot,
  verifyDeltaConsistency,
} from './delta-sync.mjs';
import {
  canvasToPngBlob,
  generateB50PosterCanvas,
  generateLevelBoardCanvas,
  getBoardRankClass,
} from './poster.mjs';
import {
  analyzeRating,
  compareByRating,
  matchesSongQuery,
} from './rating.mjs';
import {
  clearScraperCaches,
  detectGameVersion,
  extractMusicDetailIdentity,
  extractProfileFromDoc,
  fetchDifficultyScores,
  fetchFavoriteFriends,
  fetchFriendDifficultyScores,
  fetchPage,
  fetchRatingTargetFallback,
  fetchRecentPlays,
  parseDifficultyScoresFromDoc,
  parseFavoriteFriendsFromDoc,
  parseMusicDetailPlayCounts,
  parsePlaylogRowsFromDoc,
  parseRatingTargetFromDoc,
  readVersionFromDoc,
  replacePageLevelsWithConstants,
  restorePageLevels,
} from './scraper.mjs';
import {
  buildLevelBoardData,
  computeDxStarStats,
  computeLevelRankMatrix,
  computeTagStats,
  extractAliasesForSong,
  extractSheetMeta,
  getPlateOptions,
  getPlateShortTitle,
  matchPlateRecords,
} from './stats.mjs';
import {
  bumpCacheEpoch,
  getCacheEpoch,
  getScopedStorageKey,
  isCurrentCacheEpoch,
  listStoredPlayerScopes,
  loadBootMeta,
  loadCachedWithTTL,
  lsGet,
  lsRemove,
  lsRemoveByPrefix,
  lsSet,
  migrateLegacyUnscopedPlayerData,
  saveCachedWithSizeGuard,
  saveCachedWithTTL,
  syncCacheEpochFromStorage,
  trySaveBootMeta,
} from './storage.mjs';
import { FAB_STYLES, MODAL_STYLES } from './styles.mjs';
import {
  buildPlayerScopeKey,
  computePlayCountsCacheExpireAt,
  copyTextWithFallback,
  esc,
  filterCoverUrls,
  formatTagDescHtml,
  formatTime,
  getArcadeSongLink,
  getChartTypeName,
  getCoverUrls,
  getDxStars,
  getPlayCountTier,
  getRankByAchv,
  getRecordKey,
  getRegionFromOrigin,
  getSheetIdForDxRatingNet,
  getSongKey,
  getText,
  getVersionName,
  haversineKm,
  indexArcadeVenues,
  isTimestampFresh,
  parseManualOverrides,
  pruneExpiredPlayCounts,
  scheduleIdle,
  sleep,
} from './utils.mjs';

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
