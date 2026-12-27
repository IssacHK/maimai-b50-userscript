// =========================================================================
// 方案 B：兩段式介面樣式（開頁只注入 FAB_STYLES < 2KB；首次打開彈窗先掛載 MODAL_STYLES）
// 並為長列表卡片啟用 content-visibility: auto 跳過螢幕外排版開銷
// =========================================================================

export const FAB_STYLES = `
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

export const MODAL_STYLES = `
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
