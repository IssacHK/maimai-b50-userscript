import {
  ChartType,
  DIFF_COLORS,
  DIFF_SHORT,
  DX_STAR_DEFS,
  SOURCE_LABELS,
} from './constants.mjs';
import { loadImagesPool } from './cover-cache.mjs';
import { computeDxStarStats, computeTagStats } from './stats.mjs';
import { getRecordKey, getVersionName } from './utils.mjs';

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang HK", "Noto Sans TC", "Hiragino Sans", sans-serif';

// 字寬截斷 LRU 快取，避免重繪 50～200 張卡片時重複二分搜尋 measureText
const textTruncateCache = new Map();

export function roundRectPath(ctx, x, y, w, h, r) {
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

export function drawRoundedCover(ctx, img, x, y, w, h, r, fallbackColor) {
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

export function truncateCanvasText(ctx, text, maxW) {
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

export function getPosterPalette(theme) {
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

export function getBoardRankClass(it) {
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

export function canvasToPngBlob(canvas) {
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

export async function generateLevelBoardCanvas(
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

export async function generateB50PosterCanvas(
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
