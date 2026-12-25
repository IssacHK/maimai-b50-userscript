#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const OUT_FILE = path.join(ROOT_DIR, 'maimai-b50-private.user.js');

// 嚴格拓撲排序嘅模組清單（每個檔案均可直接被 node --test 單獨 import 測試）
const MODULE_ORDER = [
  'constants.mjs',
  'utils.mjs',
  'storage.mjs',
  'db.mjs',
  'scraper.mjs',
  'delta-sync.mjs',
  'rating.mjs',
  'stats.mjs',
  'cover-cache.mjs',
  'poster.mjs',
  'styles.mjs',
  'app.mjs',
];

function stripModuleSyntax(code, filename) {
  // 1. 移除所有本地 ES module import 區塊（支援單行與多行 import { ... } from './...'）
  let out = code.replace(
    /^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]\.\/[^'"]+['"];?\s*$/gm,
    ''
  );
  // 2. 移除 export 關鍵字（保留宣告本身喺 IIFE 作用域內共享）
  out = out.replace(
    /^(\s*)export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm,
    '$1'
  );
  // 3. 檢查有冇殘留未處理嘅 import/export
  if (/^\s*(?:import|export)\b/m.test(out)) {
    throw new Error(`Residual import/export syntax found in ${filename}`);
  }
  return `  // --- [Module: ${filename}] ---\n` + out.trim() + '\n';
}

async function main() {
  const { USERSCRIPT_VERSION } = await import('../src/constants.mjs');

  const header = `// ==UserScript==
// @name         maimai DX B50 直觀檢視器 (Private)
// @namespace    local.maimai.b50.private
// @version      ${USERSCRIPT_VERSION}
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
`;

  const chunks = [header];
  for (const modName of MODULE_ORDER) {
    const fullPath = path.join(SRC_DIR, modName);
    const raw = await fs.readFile(fullPath, 'utf8');
    chunks.push(stripModuleSyntax(raw, modName));
  }
  chunks.push('})();\n');

  const bundle = chunks.join('\n');

  // 以 V8 vm.Script 編譯檢查語法，杜絕任何語法或重複宣告錯誤（例如重名 const/let/function）
  new vm.Script(bundle, { filename: 'maimai-b50-private.user.js' });

  await fs.writeFile(OUT_FILE, bundle, 'utf8');
  const bytes = Buffer.byteLength(bundle, 'utf8');
  const lines = bundle.split('\n').length;
  console.log(
    `[build-userscript] Built maimai-b50-private.user.js v${USERSCRIPT_VERSION} (${lines} lines, ${(bytes / 1024).toFixed(1)} KB) — syntax verified.`
  );
}

main().catch((err) => {
  console.error('[build-userscript] Build failed:', err);
  process.exit(1);
});
