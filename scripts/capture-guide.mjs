#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'docs', 'guide', 'img');

const PORT = Number(process.env.KDOJO_CAPTURE_PORT || 1420);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const VIEWPORT = { width: 1480, height: 920 };
const DEVICE_SCALE = 1;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isServerReady(url) {
  try {
    const res = await fetch(url, { method: 'GET' });
    return res.ok;
  } catch {
    return false;
  }
}

async function ensureDevServer() {
  if (await isServerReady(BASE_URL)) {
    return { child: null, started: false };
  }

  const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(npxCmd, ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env },
  });

  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Vite dev server exited early (${child.exitCode}):\n${stderrBuf}`);
    }
    if (await isServerReady(BASE_URL)) {
      return { child, started: true };
    }
    await sleep(250);
  }

  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for Vite dev server at ${BASE_URL}:\n${stderrBuf}`);
}

async function stopDevServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  const deadline = Date.now() + 5000;
  while (child.exitCode === null && Date.now() < deadline) {
    await sleep(100);
  }
  if (child.exitCode === null) {
    child.kill('SIGKILL');
  }
}

async function createPage(browser, { skipTour = true } = {}) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    locale: 'zh-CN',
  });
  if (skipTour) {
    await context.addInitScript(() => {
      window.localStorage.setItem('kdojo_onboarding_done_v1', '1');
    });
  }
  const page = await context.newPage();
  return { context, page };
}

async function waitForChartReady(page) {
  await page.waitForSelector('.chart-canvas-host canvas', { state: 'visible', timeout: 15_000 });
  await page.waitForSelector('.hud-ohlc', { state: 'visible', timeout: 15_000 });
  await sleep(650);
}

async function saveShot(page, filename) {
  const outPath = path.join(OUT_DIR, filename);
  await page.screenshot({ path: outPath, type: 'png' });
  const stat = fs.statSync(outPath);
  console.log(`Captured ${filename} (${Math.round(stat.size / 1024)} KB)`);
}

async function captureAll(browser) {
  // 1. wizard.png — First-run data directory setup screen
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(`${BASE_URL}/?wizard=1`, { waitUntil: 'networkidle' });
      await page.waitForSelector('.wizard-screen', { state: 'visible' });
      await sleep(500);
      await saveShot(page, 'wizard.png');
    } finally {
      await context.close();
    }
  }

  // 2. overview.png + 3. search.png + 4. indicators.png
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await waitForChartReady(page);
      await page.waitForSelector('.wl-row', { state: 'visible' });
      await page.waitForSelector('.bottom-panel .data-table tbody tr', { state: 'visible' });
      await sleep(400);
      await saveShot(page, 'overview.png');

      // 3. search.png — Symbol search palette with query matching 600519 贵州茅台
      await page.click('.symbol-trigger');
      await page.waitForSelector('.palette-input', { state: 'visible' });
      await sleep(120);
      await page.locator('.palette-input').click();
      await page.locator('.palette-input').pressSequentially('60', { delay: 45 });
      await sleep(320);
      await page.waitForSelector('.search-result-row', { state: 'visible' });
      await page.keyboard.press('ArrowDown');
      await sleep(180);
      await saveShot(page, 'search.png');
      await page.keyboard.press('Escape');
      await sleep(200);

      // 4. indicators.png — Indicator management modal with MA params expanded & MACD enabled
      await page.click('[data-tour="indicators"]');
      await page.waitForSelector('.modal-box', { state: 'visible' });
      // Enable MACD sub-indicator
      const macdRow = page.locator('.ind-item', { hasText: 'MACD 指数平滑异同' });
      await macdRow.locator('.kd-switch').click();
      await sleep(250);
      // Expand MA parameter editor and scroll modal body back to top so all sections show cleanly
      const maRow = page.locator('.ind-item', { hasText: 'MA 移动平均线' });
      await maRow.getByRole('button', { name: '参数' }).click();
      await page.locator('.modal-body').evaluate((el) => {
        el.scrollTop = 0;
      });
      await sleep(300);
      await saveShot(page, 'indicators.png');
    } finally {
      await context.close();
    }
  }

  // 5. drawing.png — Chart with multiple clear user drawings aligned to visible price structure
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await waitForChartReady(page);

      const hostBox = await page.locator('.chart-canvas-host').boundingBox();
      if (!hostBox) throw new Error('Chart canvas host bounding box not found');

      // Candle main pane occupies upper portion above VOL (~96px) & xAxis (~28px), left of yAxis (~68px)
      const usableW = hostBox.width - 78;
      const mainH = Math.max(180, hostBox.height - 140);
      const pt = (rx, ry) => ({
        x: Math.round(hostBox.x + 24 + usableW * rx),
        y: Math.round(hostBox.y + 26 + mainH * ry),
      });

      const railBtns = page.locator('.drawing-rail .draw-tool-btn');

      // Turn off magnet temporarily so demo lines land cleanly at chosen visual anchors
      // Rail order: 0 cursor, 1 trend, 2 ray, 3 segment, 4 horizLine, 5 horizRay, 6 priceLine,
      //             7 channel, 8 fib, 9 priceRangeRect, 10 textAnnotation, 11 magnet
      await railBtns.nth(11).click();
      await sleep(150);

      // (a) Horizontal resistance line near prior swing high (~195)
      await railBtns.nth(4).click();
      await sleep(120);
      const h1 = pt(0.24, 0.14);
      await page.mouse.click(h1.x, h1.y);
      await sleep(220);

      // (b) Descending trendline tracking the Jul-Sep pullback highs
      await railBtns.nth(3).click();
      await sleep(120);
      const s1 = pt(0.24, 0.14);
      const s2 = pt(0.68, 0.67);
      await page.mouse.click(s1.x, s1.y);
      await sleep(150);
      await page.mouse.click(s2.x, s2.y);
      await sleep(220);

      // (c) Price range measurement box capturing the bottom-to-rebound swing
      await railBtns.nth(9).click();
      await sleep(120);
      const r1 = pt(0.75, 0.87);
      const r2 = pt(0.95, 0.56);
      await page.mouse.click(r1.x, r1.y);
      await sleep(150);
      await page.mouse.click(r2.x, r2.y);
      await sleep(220);

      // (d) Text annotation marking resistance level
      await railBtns.nth(10).click();
      await sleep(150);
      await page.fill('.pane-float-banner input', '前高压力位');
      await page.click('.pane-float-banner button:has-text("放置")');
      await sleep(150);
      const t1 = pt(0.42, 0.13);
      await page.mouse.click(t1.x, t1.y);
      await sleep(250);

      // Re-enable magnet so rail shows active magnet state, move pointer away to hide crosshair
      await railBtns.nth(11).click();
      await page.mouse.move(10, 10);
      await sleep(450);

      await saveShot(page, 'drawing.png');
    } finally {
      await context.close();
    }
  }

  // 6. replay.png — Active Bar Replay with an open T+1 position & buy marker
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await waitForChartReady(page);

      // Show right panel Sentiment tab to illustrate cursor-synchronized sentiment
      await page.locator('.right-panel .panel-tab', { hasText: '情绪' }).click();
      await sleep(300);

      // Enter replay picking mode and start at default historical date (~30 days ago)
      await page.click('[data-tour="replay"]');
      await page.waitForSelector('.replay-bar button:has-text("开始回放")', { state: 'visible' });
      await page.click('.replay-bar button:has-text("开始回放")');
      await page.waitForSelector('.replay-bar button:has-text("买入（次根开盘）")', {
        state: 'visible',
      });
      await sleep(500);

      // Select 500股 (5手) and place buy order
      const lotSelect = page.locator('.replay-bar select').nth(1);
      await lotSelect.selectOption('500');
      await page.fill('.replay-bar input[placeholder*="买卖理由"]', '回踩均线企稳，试仓一笔');
      await page.click('.replay-bar button:has-text("买入（次根开盘）")');
      await sleep(300);

      // Step forward 6 bars so order fills on next open and shows live position + PnL
      const stepBtn = page.locator('.replay-bar button:has-text("下一根")');
      for (let i = 0; i < 6; i++) {
        await stepBtn.click();
        await sleep(260);
      }

      // Let transient toast auto-dismiss for a crisp screenshot
      await page.mouse.move(10, 10);
      await sleep(3300);
      await saveShot(page, 'replay.png');
    } finally {
      await context.close();
    }
  }

  // 7. blind.png + 8. blind-reveal.png
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await waitForChartReady(page);

      // Open blind launch modal and pick "当日涨停"
      await page.click('[data-tour="blind"]');
      await page.waitForSelector('.modal-box', { state: 'visible' });
      await page.locator('.modal-box button', { hasText: '当日涨停' }).click();
      await sleep(250);
      await saveShot(page, 'blind.png');

      // Start daily blind test and submit 5 varied judgments
      await page.locator('.modal-box button', { hasText: '开始盲测' }).click();
      await page.waitForSelector('.replay-bar.blind-theme', { state: 'visible' });
      await sleep(600);

      const steps = [
        { btn: '看多/买入', conf: '4', note: '首板放量突破，观察次日溢价' },
        { btn: '持有', conf: '4', note: '缩量承接良好，继续持有观察' },
        { btn: '卖出', conf: '3', note: '冲高滞涨量能放大，先兑现利润' },
        { btn: '观望', conf: '4', note: '高位分歧明显，空仓等待企稳' },
        { btn: '看多/买入', conf: '3', note: '回踩 5 日线获得支撑，轻仓博弈' },
      ];

      for (const s of steps) {
        const noteInput = page.locator('.replay-bar.blind-theme input[placeholder*="判断依据"]');
        if (!(await noteInput.isVisible())) break;
        await page.locator('.replay-bar.blind-theme .conf-dot', { hasText: s.conf }).click();
        await noteInput.fill(s.note);
        await page.locator('.replay-bar.blind-theme button', { hasText: s.btn }).click();
        await sleep(350);
      }

      // Reveal results
      await page.locator('.replay-bar.blind-theme button', { hasText: '提前揭晓' }).click();
      await page.waitForSelector('.modal-box.wide', { state: 'visible' });
      await sleep(450);
      await saveShot(page, 'blind-reveal.png');
    } finally {
      await context.close();
    }
  }

  // 9. sentiment.png — Sentiment cycle page with 3 curves and ladder
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('.top-bar button[role="tab"]', { hasText: '情绪周期' }).click();
      await page.waitForSelector('.curve-card canvas', { state: 'visible' });
      await page.waitForSelector('.sentiment-right .data-table tbody tr', { state: 'visible' });
      await sleep(700);
      await saveShot(page, 'sentiment.png');
    } finally {
      await context.close();
    }
  }

  // 10. stats.png — Journal & win-rate statistics page
  {
    const { context, page } = await createPage(browser, { skipTour: true });
    try {
      await page.goto(BASE_URL, { waitUntil: 'networkidle' });
      await page.locator('.top-bar button[role="tab"]', { hasText: '统计' }).click();
      await page.waitForSelector('.kpi-row', { state: 'visible' });
      await page.waitForSelector('.stat-bars-grid', { state: 'visible' });
      await page.waitForSelector('.stats-scroll .data-table tbody tr', { state: 'visible' });
      await sleep(500);
      await saveShot(page, 'stats.png');
    } finally {
      await context.close();
    }
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = await ensureDevServer();
  let browser = null;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
    });
    await captureAll(browser);
    console.log(`All 10 guide screenshots saved to ${OUT_DIR}`);
  } finally {
    if (browser) await browser.close();
    if (server.started) await stopDevServer(server.child);
  }
}

main().catch((err) => {
  console.error('Guide capture failed:', err);
  process.exit(1);
});
