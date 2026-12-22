# maimai DX B50 直觀檢視器 (Private Userscript)

一鍵喺 `maimaidx.jp` / `maimaidx-eng.com` 本頁擷取並檢視**自己與最愛好友**嘅 B50（免開新分頁、免 `window.opener`、純本地運算、`@grant none`）。

## 一鍵安裝 / 更新（Safari / Chrome / Edge / Firefox + Tampermonkey）

直接開啟以下連結：

https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js

## 主要功能（v1.2.0）

- 懸浮 **`B50`** 按鈕（已移至左下角，避免遮住官方 `Top/Bottom` 箭嘴）+ Shadow DOM 隔離彈窗（亦支援 `Alt+B` / `Esc`）
- **頁面 LEVEL 自動轉譜面定數**：喺最近遊玩紀錄、單曲詳情、歌曲清單、Rating 對象曲及好友對戰頁自動將 `14` / `14+` 顯示成 `14.1` / `14.2`（可喺頂部工具列開關「頁面定數」）
- **B50 歌曲封面圖片**：支援卡片與表格模式顯示歌曲封面（自動於 `otoge-db` PNG → `reiwa.f5.si` WebP → `DXRating` JPG 之間切換，無圖時顯示預設佔位）
- **好友 B50**：內建 **`👥 好友 B50`** 分頁（亦可直接喺好友頁點「📊 睇 B50」），讀取已加入「最愛」嘅好友 B50
- 三層公開定數來源自動備援：`myjian (magic.json)` → `DXRating v1 API` → `otoge-db`
- 獨立 **`↻ 更新定數`** 按鈕（強制更新定數表，唔會清走手動覆蓋）
- 匯出純文字 B50、全部 JSON、DXRating.net 格式 JSON
- 已內建 `@updateURL` / `@downloadURL`，支援 Tampermonkey 自動更新

> 所有遊玩成績只會儲存喺你瀏覽器本地 `localStorage`，本 Repo 唔包含任何個人資料或憑證。