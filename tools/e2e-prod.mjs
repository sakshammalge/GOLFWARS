// Local-only check of the production setup (not run in CI): the game server serves the built
// client, and two Chrome pages create/join a room over the SAME origin (no VITE_SERVER_URL).
//
//   NODE_ENV=production pnpm install --frozen-lockfile --prod=false
//   pnpm build:libs && pnpm --filter @golfwars/server build && pnpm --filter @golfwars/client build
//   PORT=10000 NODE_ENV=production pnpm --filter @golfwars/server start   (in another terminal)
//   node tools/e2e-prod.mjs [http://localhost:10000]
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:10000';
const chrome = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`ok: ${msg}`);
};
async function waitUntil(fn, msg, timeout = 30000) {
  const t0 = Date.now();
  for (;;) {
    if (await fn()) return;
    if (Date.now() - t0 > timeout) throw new Error(`TIMEOUT waiting for: ${msg}`);
    await sleep(100);
  }
}

const health = await fetch(`${base}/health`).then((r) => r.json());
assert(health.ok === true, '/health is ok');
const html = await fetch(`${base}/`).then((r) => r.text());
const asset = html.match(/\/assets\/[^"']+\.js/)?.[0];
assert(!!asset, `index.html references a hashed asset (${asset})`);
const ar = await fetch(`${base}${asset}`);
assert(ar.headers.get('cache-control')?.includes('immutable'), 'hashed asset is immutable-cached');

const browser = await chromium.launch({
  executablePath: chrome,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
async function newPlayer(name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text()))
      errors.push(`${name}: ${m.text()}`);
  });
  return page;
}

try {
  const A = await newPlayer('A');
  const B = await newPlayer('B');
  await A.goto(base);
  assert((await A.title()).length > 0, `page loads (title "${await A.title()}")`);
  await A.waitForSelector('#create-room');
  assert(true, 'title screen shows Create room');
  await A.fill('#nick', 'Ada');
  await A.click('#create-room');
  await A.waitForSelector('#room-code');
  const code = (await A.innerText('#room-code')).trim();
  assert(/^[A-HJ-NP-Z]{5}$/.test(code), `room code looks right (${code})`);
  const link = await A.inputValue('#share-link');
  assert(link.startsWith(base) && link.includes(`?room=${code}`), `share link is ${link}`);
  await B.goto(link);
  await B.fill('#nick', 'Bob');
  await B.click('#join-room');
  await B.waitForSelector('#room-code');
  await waitUntil(async () => (await A.locator('.player').count()) === 2, 'A sees 2 players');
  await waitUntil(async () => (await B.locator('.player').count()) === 2, 'B sees 2 players');
  const namesA = await A.locator('.player').allInnerTexts();
  assert(
    namesA.join(' ').includes('Ada') && namesA.join(' ').includes('Bob'),
    `lobby lists both players (${namesA.map((s) => s.replace(/\s+/g, ' ')).join(' | ')})`,
  );
  assert(errors.length === 0, `no page errors ${errors.join('; ')}`);
  console.log('E2E PROD PASSED');
} finally {
  await browser.close();
}
