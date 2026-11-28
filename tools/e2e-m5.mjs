// Local-only browser check for M5 (content and polish; not run in CI: needs Chrome + WebGL).
//
//   pnpm build:libs && pnpm e2e:m5
//
// Starts its own game server (port 2597, GOLFWARS_CHEATS=1 test hook) and Vite dev server (port
// 5197). Two Chrome pages play the 6-hole Kitchen Table to the podium (each picks a different
// Windup in the lobby; both hole out on every hole), then a third page finishes the offline
// tutorial hole from the title screen. Screenshots go to docs/screenshots/m5-*.png.
// Uses the system Chrome (software GL, ~10 fps).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { KITCHEN_TABLE, holeBounds } from '../packages/courses/dist/src/index.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = `${root}docs/screenshots/`;
mkdirSync(outDir, { recursive: true });
const chrome = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SERVER_PORT = 2597;
const CLIENT_PORT = 5197;
const base = `http://localhost:${CLIENT_PORT}`;
const balanceFile = join(mkdtempSync(join(tmpdir(), 'golfwars-e2e-')), 'balance.dev.json');
// Software GL is slow: a long hole timer so the clock never ends a hole by itself.
writeFileSync(balanceFile, JSON.stringify({ match: { holeTimeSeconds: 900 } }));

const children = [];
function run(cmd, args, env) {
  const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'ignore' });
  children.push(p);
  return p;
}
const stopAll = () => children.forEach((c) => c.kill('SIGTERM'));
process.on('exit', stopAll);

const assert = (cond, msg) => {
  if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
  console.log(`ok: ${msg}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUntil(fn, msg, timeout = 30000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`TIMEOUT waiting for: ${msg}`);
    await sleep(100);
  }
}
async function waitHttp(url) {
  await waitUntil(
    async () =>
      fetch(url)
        .then((r) => r.ok)
        .catch(() => false),
    url,
    60000,
  );
}

run('pnpm', ['--filter', '@golfwars/server', 'exec', 'tsx', 'src/index.ts'], {
  PORT: String(SERVER_PORT),
  GOLFWARS_CHEATS: '1',
  GOLFWARS_BALANCE_FILE: balanceFile,
});
run(
  'pnpm',
  ['--filter', '@golfwars/client', 'exec', 'vite', '--port', String(CLIENT_PORT), '--strictPort'],
  { VITE_SERVER_URL: `ws://localhost:${SERVER_PORT}` },
);
await waitHttp(`http://localhost:${SERVER_PORT}/health`);
await waitHttp(base);

const browser = await chromium.launch({
  executablePath: chrome,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
  ],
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
const st = (page) => page.evaluate(() => window.golfwars?.state());
const gw = (page, expr) => page.evaluate(`window.golfwars.${expr}`);
const shot = (page, name) => page.screenshot({ path: `${outDir}m5-${name}.png` });

try {
  const A = await newPlayer('A');
  const B = await newPlayer('B');

  // --- title screen --------------------------------------------------------------------------
  await A.goto(`${base}/?cheats`);
  await A.waitForSelector('#create-room');
  for (const id of ['#create-room', '#join-room', '#play-tutorial', '#play-solo', '#open-settings'])
    assert((await A.locator(id).count()) === 1, `title screen has ${id}`);
  await sleep(1500);
  await shot(A, 'title');

  // --- settings panel (keyboard reachable, persisted) -----------------------------------------
  await A.click('#open-settings');
  await A.waitForSelector('#settings:not([hidden])');
  await sleep(300);
  await shot(A, 'settings');
  await A.locator('#settings input[type=checkbox]').first().focus();
  await A.keyboard.press('Space');
  const stored = await A.evaluate(() => localStorage.getItem('golfwars.settings'));
  assert(stored && stored.includes('{'), `settings persisted to localStorage (${stored})`);
  await A.keyboard.press('Escape');
  await waitUntil(async () => !(await A.locator('#settings').isVisible()), 'Esc closes settings');

  // --- lobby: two different Windups, a course, ready --------------------------------------------
  await A.fill('#nick', 'Ada');
  await A.click('#create-room');
  await A.waitForSelector('#room-code');
  assert(
    (await A.locator('#course-kitchen.sel').count()) === 1,
    'Kitchen Table is the default course',
  );
  const link = await A.inputValue('#share-link');
  await B.goto(`${link}&cheats`);
  await B.fill('#nick', 'Bob');
  await B.click('#join-room');
  await B.waitForSelector('#room-code');
  assert(
    (await B.locator('#course-picker button, #course-picker .course-opt').count()) >= 2,
    'B sees the course list',
  );
  await waitUntil(async () => (await A.locator('.player').count()) === 2, 'A sees 2 players');
  await A.click('#windup-1'); // Marmalade
  await B.click('#windup-3'); // Pip
  await A.locator('.swatch').nth(2).click();
  await B.locator('.swatch').nth(5).click();
  await waitUntil(async () => {
    const t = (await A.locator('.player').allInnerTexts()).join(' | ');
    return /Marmalade/.test(t) && /Pip/.test(t);
  }, "A's lobby lists both chosen Windups (synced through room state)");
  await A.click('#ready-toggle');
  await B.click('#ready-toggle');
  await sleep(1200);
  await shot(A, 'lobby');

  // --- play all six holes ------------------------------------------------------------------------
  await A.click('#start-match');
  await waitUntil(
    async () => (await st(A))?.ready && (await st(B))?.ready,
    'first snapshots',
    60000,
  );
  const sa = await st(A);
  assert(sa.slot !== (await st(B)).slot, 'two different seats');

  for (let i = 0; i < KITCHEN_TABLE.length; i++) {
    const hole = KITCHEN_TABLE[i];
    await waitUntil(
      async () => (await st(A)).phase === 'playing' && (await st(A)).hole === i,
      `hole ${i + 1} (${hole.name}) in play`,
      90000,
    );
    const ids = await gw(A, 'hazardIds()');
    assert(
      JSON.stringify(ids) === JSON.stringify(hole.hazards.map((h) => h.id)),
      `hole ${i + 1} ${hole.name}: client loaded hazards [${ids.join(', ')}]`,
    );

    // Wide shot over the whole hole (the camera is pinned on the middle of its bounds).
    const b = holeBounds(hole);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
    await A.evaluate(
      ([x, y, z, d]) => {
        window.golfwars.pinCamera([x, y, z]);
        window.golfwars.cam(d, 1.0);
      },
      [cx, 0.5, cz, Math.max(14, span * 1.15)],
    );
    // Give a timed hazard a moment, then photograph it mid-motion.
    const hz = hole.hazards[0];
    if (hz) {
      const t0 = await gw(A, 'renderTick()');
      await sleep(1500);
      const t1 = await gw(A, 'renderTick()');
      assert(t1 > t0, `hole ${i + 1}: the hazard clock (server tick) advances (${t0} -> ${t1})`);
    }
    if (hz && (hz.kind === 'popper' || hz.kind === 'gust')) {
      await waitUntil(() => gw(A, 'hazardActive()'), `hole ${i + 1}: ${hz.kind} fires`, 20000);
      await sleep(250);
    } else await sleep(1200);
    await shot(A, `hole-${i + 1}-${hole.id}`);
    await A.evaluate(() => window.golfwars.pinCamera(null));

    // Both players sink it (A first), as the host-side cheat does.
    await A.evaluate(() => window.golfwars.cheat('holeout'));
    await waitUntil(
      async () => (await st(A)).players.find((p) => p.slot === sa.slot)?.holed,
      `A holed out on hole ${i + 1}`,
    );
    await sleep(300);
    await B.evaluate(() => window.golfwars.cheat('holeout'));
    if (i < KITCHEN_TABLE.length - 1) {
      await A.waitForSelector('#hole-results:not([hidden])', { timeout: 30000 });
    }
  }

  // --- podium -------------------------------------------------------------------------------------
  await A.waitForSelector('#match-board:not([hidden])', { timeout: 90000 });
  await sleep(1500);
  await shot(A, 'podium');
  const podium = await A.locator('#match-board .podium .step').allInnerTexts();
  assert(
    podium.length === 2,
    `podium has both players (${podium.join(' | ').replace(/\s+/g, ' ')})`,
  );
  const table = (await A.locator('#match-board tr').allInnerTexts())
    .join(' | ')
    .replace(/\s+/g, ' ');
  assert(
    KITCHEN_TABLE.every((_, i) => table.includes(String(i + 1))),
    `scorecard has six hole columns: ${table}`,
  );

  // --- tutorial: offline, from the title screen ------------------------------------------------
  const C = await newPlayer('C');
  await C.goto(`${base}/?cheats`);
  const t0 = Date.now();
  await C.click('#play-tutorial');
  await C.waitForSelector('#tutorial');
  const tut = () => C.evaluate(() => window.golfwars.tutorial());
  const stepIs = async (id) => (await tut()).step === id;
  const gwc = (expr) => C.evaluate(`window.golfwars.${expr}`);
  await waitUntil(
    async () => (await C.evaluate(() => window.golfwars.state().phase)) === 'playing',
    'tutorial in play',
    30000,
  );
  await sleep(500);
  await shot(C, 'tutorial');
  assert(await stepIs('walk'), 'tutorial starts with "walk to your ball"');
  assert(/ball/i.test(await C.innerText('#tutorial')), 'the first prompt mentions the ball');

  // 1. Walk to the ball with real keys (W is "away from the camera", A is left).
  await C.keyboard.down('KeyW');
  await C.keyboard.down('KeyA');
  await waitUntil(async () => !(await stepIs('walk')), 'walked to the ball', 20000);
  await C.keyboard.up('KeyW');
  await C.keyboard.up('KeyA');
  // 2. Charge and hit: hold the left mouse, release.
  await waitUntil(async () => (await gwc('state()')).canShoot, 'the ball can be hit', 20000);
  await C.mouse.move(640, 300);
  await C.mouse.down();
  await sleep(500);
  await C.mouse.up();
  await waitUntil(async () => !(await stepIs('hit')), 'hit the ball', 10000);
  // 3. Sprint until the key is below 70%.
  assert(await stepIs('sprint'), 'prompt asks to sprint');
  await C.keyboard.down('ShiftLeft');
  await C.keyboard.down('KeyW');
  await waitUntil(async () => !(await stepIs('sprint')), 'sprinted until the key dropped', 30000);
  await C.keyboard.up('KeyW');
  await C.keyboard.up('ShiftLeft');
  // 4. Winding Post: stand next to it until the key is wound up again.
  assert(await stepIs('post'), 'prompt asks to use the Winding Post');
  await C.evaluate(() => window.golfwars.tp(-1.3, 4.3));
  await waitUntil(async () => !(await stepIs('post')), 'rewound the key at the post', 30000);
  // 5. Bonk the dummy with F.
  assert(await stepIs('bonk'), 'prompt asks to bonk the dummy');
  await C.evaluate(() => window.golfwars.tp(-1.4, -1.1));
  await sleep(400);
  await shot(C, 'tutorial-bonk');
  for (let i = 0; i < 12 && (await stepIs('bonk')); i++) {
    await C.keyboard.press('KeyF');
    await sleep(1500);
  }
  assert(!(await stepIs('bonk')), 'dummy bonked over');
  // 6. The crate: walk onto it.
  await C.evaluate(() => window.golfwars.tp(2.2, -5.2));
  await waitUntil(async () => !(await stepIs('crate')), 'picked up the crate', 20000);
  // 7. Use the gadget with Q.
  assert(await stepIs('gadget'), 'prompt asks to use the gadget');
  for (let i = 0; i < 10 && (await stepIs('gadget')); i++) {
    await sleep(900); // a fresh pickup has a short use cooldown
    await C.keyboard.press('KeyQ');
  }
  await waitUntil(async () => !(await stepIs('gadget')), 'used the gadget', 10000);
  // 8. Sink the ball: ball near the cup, Windup beside it, aim and tap.
  assert(await stepIs('sink'), 'prompt asks to sink the ball');
  await sleep(6000); // let the fan gust pass
  await C.evaluate(() => {
    window.golfwars.ballAt(0, -10.6);
    window.golfwars.tp(0, -9.9);
  });
  await sleep(600);
  for (let i = 0; i < 8 && !(await gwc('tutorial()')).finished; i++) {
    await C.evaluate(() => window.golfwars.aimCameraAt(0, -30));
    if ((await gwc('state()')).canShoot) {
      await C.mouse.move(640, 300);
      await C.mouse.down();
      await sleep(120);
      await C.mouse.up();
    }
    await sleep(4000);
    const s = await gwc('state()');
    if (!(await gwc('tutorial()')).finished && s.ballState === 'resting' && s.phase === 'playing') {
      await C.evaluate(() => {
        window.golfwars.ballAt(0, -10.6);
        window.golfwars.tp(0, -9.9);
      });
      await sleep(500);
    }
  }
  await waitUntil(async () => (await gwc('tutorial()')).finished, 'tutorial finished', 20000);
  const secs = (Date.now() - t0) / 1000;
  await sleep(800);
  await shot(C, 'tutorial-done');
  console.log(`tutorial took ${secs.toFixed(0)} s (with software rendering and teleports)`);
  assert(secs < 120, 'tutorial completes in under 2 minutes');

  assert(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  console.log('\nM5 e2e passed');
} catch (e) {
  console.error(e);
  if (errors.length) console.error('page errors:\n' + errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  stopAll();
}
