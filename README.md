# maimai DX B50 直觀檢視器 (Private Userscript)

喺 `maimaidx.jp` / `maimaidx-eng.com` 本頁擷取並檢視**自己與最愛好友**嘅 B50（免開新分頁、免 `window.opener`、純前端架構、`@grant none`、不設自架後端）。

## 一鍵安裝 / 更新（Safari / Chrome / Edge / Firefox + Tampermonkey / Userscripts）

直接開啟以下連結：

https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js

## 主要功能與限制說明（v2.0.1）

- **⚡ 惰性啟動（開頁輕量載入）**：將懸浮 **`B50`** 按鈕與主彈窗拆開；日常瀏覽 maimai-NET 同步啟動時只讀取極細嘅 `boot_meta_v2` 摘要與按鈕樣式，首次點擊 **`B50`** 或執行閒置增強時先載入完整介面與資料；長列表亦使用 `content-visibility: auto` 減少螢幕外排版負擔。
- **👤 多帳號獨立命名空間隔離**：成績、遊玩次數、手動覆蓋與斷層旗標會按「區服＋玩家身分」分別存放於獨立 `localStorage` key；切換帳號時會重置記憶體狀態，避免不同玩家資料混合。頁面 DOM 欠缺玩家名稱／身分時，唔會進行被動寫入。舊版無命名空間快取會喺首次載入時嘗試自動遷移（無玩家名稱嘅舊快取會獨立存放於 `legacy_*`，不會自動混入已識別帳號）。
- **⚡ 被動同步 ＋ 1 頁差量更新（盡力而為）**：瀏覽官網 **`最近遊玩紀錄 (/record/)`**、**`單曲詳情 (/musicDetail/)`** 或 **`歌曲清單 (/musicGenre/)`** 時，若頁面結構與期望相符且能識別玩家身分，會嘗試從現成 DOM 合併更新 B50、`idx`、`SYNC / DX Score` 與 `PLAY COUNT`；按 **`⚡ 極速更新`** 預設先讀 `/record/` 1 頁並比對官網「公式 Rating」。**已知限制**：`/record/` 只涵蓋最近 **50 場**；若出現超過 50 場未同步斷層、解析出 **0 筆紀錄**、缺時間戳或 Rating 差異，會凍結游標並退回完整掃描（如官網改版亦可能導致解析失敗）。
- **🛡️ 同步安全性與寫入錯誤提示**：全量同步遇到難度頁面結構異常或舊有非空難度驟降至 0 筆時會中止並保留舊成績；清除快取會透過 `cacheEpoch` 與 `AbortController` 阻止背景下載／預熱寫回 `IndexedDB` 或 `localStorage`；`localStorage` 寫入失敗（如配額已滿或私密瀏覽限制）會明確顯示警告而唔會誤報成功。
- **🎯 遊玩次數快取（30 日 TTL）**：按需限速掃描（`⚡ 抓 B50` / `🔥 抓 13+` / `📚 續掃全部`），支援暫停。只會喺成功解析到至少 1 筆次數時將該曲 `idx` 標記為已完成，並嚴格按條目時間戳執行 30 日 TTL（唔會因為增量儲存而延長舊條目過期時間）；打新機後經過 `/record/` 會以時間戳與場次指紋嘗試差量 `+1`（只覆蓋 50 場視窗內且已識別玩家身分嘅場次）。
- **📦 預編譯曲庫與精簡資料包（GitHub Actions 排程更新）**：Workflow 預設每 12 小時排程嘗試合併公開上游 `magic.json`、`song-info`、`DXRating`（標籤/別名/物量/封面）與 `otoge-db`（實際更新時間受 GitHub Actions 排程延遲及上游可用性影響），原三方 API 仍保留作備援。Workflow 只有排程／手動資料更新工作持有 `contents: write` 權限，一般測試工作僅具唯讀權限。
- **🖼️ 本地封面快取與停用第三方封面選項**：預設開啟第三方封面載入（會向 `otoge-db.net`、`reiwa.f5.si`、`shama.dxrating.net` 發出匿名圖片請求，不含 cookies / referrer，並可快取於瀏覽器 `IndexedDB` 與記憶體；快取是否跨重開保留取決於瀏覽器私密模式及清理政策）。如希望減少外部請求，可隨時於設定列或空狀態頁取消勾選「**第三方封面**」，同步停用列表、詳情、完成表、背景預載與 PNG 匯出時嘅第三方封面抓取。
- **📊 分頁瀏覽與完整統計**：表格模式支援分頁（每頁 100 張）、`載入更多 (+100)` 與 `顯示全部`，不再限制於 400 張；未玩推薦會先對完整候選池篩選及排序，最後才截取前 60 張顯示；並包含名牌板、等級矩陣、定數完成表 PNG、DX 星星、配置標籤分析、好友 B50、機舖地圖與 B50 分享圖 PNG。
- **📋 iOS Safari 複製備援**：複製文字版 B50 失敗時（例如 iOS Safari 限制非同步剪貼簿寫入），會檢查 `execCommand('copy')` 回傳值，並喺失敗時自動開啟可全選手動拷貝視窗。
- **⚠️ 錯誤恢復入口**：即使定數曲庫載入失敗或本地快取異常，畫面仍保留「**🗑 清除本地快取**」按鈕方便重置。
- **⚙️ 免深拷貝預索引運算引擎**：`SongDatabase` 手動覆蓋使用 Overlay；未玩推薦採惰性計算；名牌板、完成表、等級矩陣、DX 星星與配置統計設有 `WeakMap` Memoize 快取；別名與香港機舖搜尋使用預建索引字串。
- 已內建 `@updateURL` / `@downloadURL`，支援 Tampermonkey 自動更新（仍維持單一檔案安裝）。

## 私隱與外部連線說明

- **不設自架後端，不上傳個人成績或圖片**：遊玩成績、設定與 PNG 繪製均喺你瀏覽器本地處理（`localStorage` / `IndexedDB` / HTML5 Canvas）。
- **外部靜態資源與連結**：腳本會按功能需要請求公開靜態資料（GitHub Raw / `myjian` / `DXRating` / `otoge-db`）；如保留「第三方封面」勾選，瀏覽或匯出圖片時亦會請求上述封面圖庫；點擊詳情或機舖連結則會前往第三方網站（如 `arcade-songs.zetaraku.dev`、Apple / Google Maps）。
- **本機儲存限制**：`localStorage` 與 `IndexedDB` 會受瀏覽器配額、Safari 清理策略及私密瀏覽模式影響；建議重要資料定期匯出 JSON 備份。

## 開發、測試與實測基準

本專案採用零外部依賴嘅 Node.js 22 原生 ESM 模組化結構（`src/*.mjs`），打包後輸出單一 `maimai-b50-private.user.js`：

```bash
npm run build:data   # 從公開上游平行抓取並編譯 data/*.json
npm run build:script # 打包並以 V8 語法檢查輸出 maimai-b50-private.user.js
npm test             # 執行自動化單元、回歸與沙箱測試
npm run bench        # 以實際編譯曲庫執行本地效能基準測試
```

本機實測數據（v2.0.1，Node.js 22，1,023 張已玩 DX MASTER 譜面）：
- 上游原始資料合計：`10,668,215 B` → 單區預編譯 `songs-intl.v1.json`：`347,009 B`、`dxr-meta.v1.json`：`654,106 B`、`arcades.v1.json`：`922,533 B`
- `analyzeRating`（免深拷貝 Overlay，未玩推薦延遲計算）：`12.235 ms`（未玩首次展開：`16.121 ms`）
- `LEVEL 14` 完成表：冷計算 `19.778 ms` → `WeakMap` 快取命中 `0.012 ms`
- `Plate 26` 名牌統計：冷計算 `1.684 ms` → 快取命中 `0.007 ms`
- 配置標籤統計：冷計算 `4.744 ms` → 快取命中 `0.018 ms`
- 預索引別名搜尋（5 個關鍵字 × 1,023 張譜面）：`5.907 ms`（14 hits）

> 本 Repo 唔包含任何個人成績、憑證或官方角色素材。數據來源及公式精度受上游公開資料更新進度影響，計算結果未必在所有情況下與官方顯示完全相同。
