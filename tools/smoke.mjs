// Optional browser smoke test. Needs Playwright with Chromium installed (not a repo dependency).
// Usage: npm run build && npx vite preview --port 4173 & node tools/smoke.mjs
import { chromium } from 'playwright';

const url = process.env.URL || 'http://localhost:4173/?auto=1';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForFunction(() => window.__game?.state === 'playing', null, { timeout: 30000 });
await page.waitForTimeout(2000);
const ok = await page.evaluate(() => window.__game.enemies.length === 6);
await browser.close();
if (errors.length || !ok) { console.error('FAIL', errors); process.exit(1); }
console.log('smoke ok');
