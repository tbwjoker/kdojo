import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  });
  const context = await browser.newContext({ viewport: { width: 1480, height: 1000 }, locale: 'zh-CN' });
  await context.addInitScript(() => {
    localStorage.setItem('kdojo_onboarding_done_v1', '1');
    localStorage.setItem('kdojo_mock_training_v1', JSON.stringify({ activeStage: 1 }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByTestId('nav-training').waitFor();
  await page.evaluate(async () => {
    const { backend } = await import('/src/api/backend.ts');
    window.sentimentReads = [];
    const original = backend.getSentiment;
    backend.getSentiment = (...args) => { window.sentimentReads.push(args); return original(...args); };
  });
  await page.getByTestId('nav-training').click();
  const card = page.getByTestId('stage1-practice-card');
  await card.getByText('历史盲测练习（阶段自评 + 5 日预判）').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="sentiment-practice-progress"]')?.textContent.includes('36 题'));
  const checkinText = await page.getByTestId('stage1-checkin-card').locator('.checkin-progress-strip').innerText();
  const reveal = page.getByTestId('practice-reveal-btn');
  await reveal.waitFor();
  assert.equal(await reveal.isDisabled(), true);
  assert.match(await card.locator('.practice-date-bar').innerText(), /已隐藏/);
  assert.ok((await page.evaluate(() => window.sentimentReads)).every(([start, end]) => start === end));
  await page.getByTestId('practice-phase-repair').click();
  assert.equal(await reveal.isDisabled(), true);
  await page.getByTestId('practice-forecast-up').click();
  assert.equal(await reveal.isEnabled(), true);
  await card.locator('input').fill('涨停与溢价改善，预判升温');
  await page.evaluate(async () => {
    const { backend } = await import('/src/api/backend.ts');
    const original = backend.sentimentQuizAdd;
    backend.sentimentQuizAdd = async (...args) => {
      backend.sentimentQuizAdd = original;
      throw new Error(`合成保存失败：${args[0].forecast}`);
    };
  });
  await reveal.click();
  await card.getByRole('alert').waitFor();
  assert.equal(await page.getByTestId('practice-reveal-panel').count(), 0);
  assert.match(await card.locator('.practice-date-bar').innerText(), /已隐藏/);
  await reveal.click();
  await page.getByTestId('practice-outcome').waitFor();
  assert.match(await page.getByTestId('practice-outcome').innerText(), /L0 → L5/);
  assert.match(await page.getByTestId('practice-reveal-panel').innerText(), /涨停与溢价改善，预判升温/);
  await page.waitForFunction(() => document.querySelector('[data-testid="sentiment-practice-progress"]')?.textContent.includes('37 题'));
  assert.equal(await page.getByTestId('stage1-checkin-card').locator('.checkin-progress-strip').innerText(), checkinText);
  await card.getByRole('button', { name: '下一题', exact: true }).click();
  await reveal.waitFor();
  assert.equal(await reveal.isDisabled(), true);
  assert.equal(await page.getByTestId('practice-outcome').count(), 0);
  await page.getByRole('tab', { name: '统计', exact: true }).click();
  const stats = page.getByTestId('sentiment-judgments');
  await stats.getByText('按你选的阶段', { exact: true }).waitFor();
  assert.match(await stats.innerText(), /已评估 37 \/ 37 题/);
  assert.equal(await stats.locator('tbody tr').count(), 4);
  await page.getByTestId('nav-training').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="sentiment-practice-progress"]')?.textContent.includes('37 题'));
  await page.getByTestId('stage-step-2').click();
  await page.waitForFunction(() => window.sentimentReads.some(([start, end]) => start !== end));
  await page.getByTestId('stage-step-1').click();
  await reveal.waitFor();
  assert.match(await card.locator('.practice-date-bar').innerText(), /已隐藏/);
  await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('kdojo_mock_sentiment_quiz_v1'));
    localStorage.setItem('kdojo_mock_sentiment_quiz_v1', JSON.stringify(rows.slice(-1)));
  });
  await page.reload();
  await page.getByRole('tab', { name: '统计', exact: true }).click();
  await stats.waitFor();
  assert.match(await stats.innerText(), /样本不足/);
  assert.match(await stats.innerText(), /已评估 1 \/ 1 题/);
  assert.deepEqual(errors, []);
  console.log('情绪练习浏览器验证通过：必选预判、失败不揭晓、保存/下一题/重载持久化、打卡隔离、统计与小样本、阶段 1 不预载历史。');
} finally {
  await browser?.close();
  await server.close();
}
