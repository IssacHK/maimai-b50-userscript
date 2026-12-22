# maimai DX B50 直觀檢視器 (Private Userscript)

一鍵喺 `maimaidx.jp` / `maimaidx-eng.com` 本頁擷取並檢視 B50（免開新分頁、免 `window.opener`、純本地運算、`@grant none`）。

## 一鍵安裝（Safari / Chrome / Edge / Firefox + Tampermonkey）

直接開啟以下連結：

https://raw.githubusercontent.com/IssacHK/maimai-b50-userscript/main/maimai-b50-private.user.js

## 主要功能

- 懸浮 **`B50`** 按鈕 + Shadow DOM 隔離彈窗（亦支援 `Alt+B` 開關、`Esc` 關閉）
- 三層公開定數來源自動備援：`myjian (magic.json)` → `DXRating v1 API` → `otoge-db`
- 獨立 **`↻ 更新定數`** 按鈕（強制更新定數表，唔會清走手動覆蓋）
- 卡片 / 表格模式切換、B50 總覽 / 新曲 / 舊曲 / 全部 / 推分建議
- 匯出純文字 B50、全部 JSON、DXRating.net 格式 JSON
- 已內建 `@updateURL` / `@downloadURL`，支援 Tampermonkey 自動更新

> 所有遊玩成績只會儲存喺你瀏覽器本地 `localStorage`，本 Repo 唔包含任何個人資料或憑證。