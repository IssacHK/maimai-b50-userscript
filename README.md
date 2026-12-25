# maimai DX B50 直觀檢視器 (Private Userscript)

一鍵喺 `maimaidx.jp` / `maimaidx-eng.com` 本頁擷取並檢視**自己與最愛好友**嘅 B50（免開新分頁、免 `window.opener`、純本地運算、`@grant none`）。

## 一鍵安裝 / 更新（Safari / Chrome / Edge / Firefox + Tampermonkey / Userscripts）

直接開啟以下連結：

https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js

## 主要功能（v1.6.0）

- **🆕 手機直屏原生大字適配**：針對 maimai-NET 手機強制 `width=480` 縮小（約 `0.81×`）問題，開啟檢視器時暫時切換原生 `width=device-width, initial-scale=1.0, viewport-fit=cover`（關閉完整還原，唔影響原網站及 iPad）；直屏放大字體與封面、表格模式自動轉成零截斷堆疊列表、輸入框 `16px` 防止 Safari 自動放大、並將設定欄收合入 **`⚙️`**（橫屏亦避開動態島）
- 懸浮 **`B50`** 按鈕（左下角，唔遮官方 `Top/Bottom` 箭嘴）+ Shadow DOM 隔離彈窗（支援 `Alt+B` / `Esc`）
- **頁面 LEVEL 自動轉譜面定數**：喺最近遊玩紀錄、單曲詳情、歌曲清單、Rating 對象曲及好友對戰頁自動將 `14` / `14+` 顯示成 `14.1` / `14.2`（可喺頂部工具列開關「頁面定數」）
- **B50 歌曲封面圖片**：卡片與表格模式顯示歌曲封面（自動於 `otoge-db` PNG → `reiwa.f5.si` WebP → `DXRating` JPG 切換，無圖時顯示佔位）
- **好友 B50**：內建 **`👥 好友 B50`** 分頁（亦可直接喺好友頁點「📊 睇 B50」），讀取已加入「最愛」嘅好友 B50
- **🆕 遊玩次數排行（`🎯 遊玩數`）**：讀取每首譜面（含 `BAS–Re:M`）嘅 `PLAY COUNT` 同最後遊玩時間，支援 **`玩得最多 ↓` / `玩得最少 ↑` / `最後遊玩 ↓`** 排序、分頁範圍（全部／B50／B15／B35）、難度與別名搜尋。採用按需限速掃描（`⚡ 抓 B50` / `🔥 抓 13+` / `📚 續掃全部`），可隨時暫停並自動儲存進度（快取 30 日）；譜面詳情彈窗亦支援單首即時讀取。
- **🆕 實體機舖地圖（`📍 機舖`）**：懶載入 `DXRating v1` 機舖數據（預設香港 **HK**，亦支援 TW / JP / SG / CN / 全球），**全部 22 間香港機舖顯示繁體中文店名、地址與地區**（支援中英文搜尋；日本維持日文、外國維持英文）；優化 Safari GPS 定位（兩段重試＋錯誤代碼提示）並新增 **香港地區一鍵出發地距離排序**，以及 **Apple Maps / Google Maps** 導航
- **🆕 DXRating 進階數據**：
  - 譜面卡片顯示最多 2 個**配置標籤**（如 `错位`、`转圈`、`绝赞段`）
  - 搜尋欄支援 **社群別名（Aliases）** 搵歌
  - 點擊任何歌曲卡片 / 歌名開啟**「譜面詳情」彈窗**，檢視物量分布（`Tap / Hold / Slide / Touch / Break / Total`）、`BPM`、發售日、譜師、配置標籤說明、別名及 `arcade-songs` 連結
- **🆕 個人統計（`📊 統計`）**：
  - **名牌板進度（Plates）**：支援 `舞`（含 Re:M）及 `真`～`廻` / `MAGiCAL`，顯示 `CLEAR / 極 (FC) / 将 (SSS) / 神 (AP) / 舞舞 (FSD)` 進度同可展開未達成曲目清單
  - **等級 × 評價累積完成度矩陣**（`12–15`，可勾選顯示 `7–11+`）
  - **DX Score 星星統計**（`✦1–✦7`，附平均比例與 Top 15）
  - **配置標籤強弱分析**（按各組平均達成率由弱至強排序，附最好 / 最弱 3 首）
- 三層公開定數來源自動備援：`myjian (magic.json)` → `DXRating v1 API` → `otoge-db`
- 獨立 **`↻ 更新定數`** 按鈕（強制更新定數表，唔會清走手動覆蓋）
- 匯出純文字 B50、全部 JSON（含 `sync` / `dxscore`）、DXRating.net 格式 JSON
- 所有新增 API 數據均採用**懶載入 + 24 小時快取 + 大小上限保護**，唔拖慢日常開 maimai-NET
- 已內建 `@updateURL` / `@downloadURL`，支援 Tampermonkey 自動更新

> 所有遊玩成績只會儲存喺你瀏覽器本地 `localStorage`，本 Repo 唔包含任何個人資料或憑證。
