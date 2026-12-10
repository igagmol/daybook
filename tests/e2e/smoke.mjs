// UI smoke tests: iPhone emulation, served under the /daybook/ sub-path like GitHub Pages.
// Uses WebKit when installed (npx playwright install webkit), otherwise Chromium.
// Run: node tests/e2e/smoke.mjs   Screenshots go to tests/e2e/screenshots/.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { webkit, chromium, devices } from 'playwright';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHOTS = join(ROOT, 'tests/e2e/screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/daybook/')) { res.writeHead(404).end(); return; }
  let p = normalize(url.pathname.slice('/daybook/'.length));
  if (p === '.' || p.endsWith('/')) p = join(p, 'index.html');
  try {
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/daybook/`;

await mkdir(SHOTS, { recursive: true });
let browserType = webkit;
let browser;
try { browser = await webkit.launch(); } catch { browserType = chromium; browser = await chromium.launch(); }
console.log(`Engine: ${browserType.name()}`);
const iphone = devices['iPhone 15 Pro'] || devices['iPhone 13'];
const results = [];
let currentPage = null;
async function step(name, fn) {
  try {
    if (currentPage && results.length) { await currentPage.reload(); await currentPage.waitForSelector('.tile'); } await fn(); results.push(['ok', name]); console.log(`ok - ${name}`); }
  catch (e) { results.push(['FAIL', name]); console.log(`FAIL - ${name}\n  ${e.message.split('\n').slice(0, 14).join('\n  ')}`); if (currentPage) await shot(currentPage, `fail-${results.length}`); }
}

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ ...iphone, ...(browserType === chromium ? {} : {}), reducedMotion: 'no-preference', ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  pageerror:', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  console:', m.text()); });
  return { ctx, page };
}

const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const openSection = async (page, label) => { await page.getByRole('button', { name: `Open ${label}`, exact: true }).click(); await page.waitForTimeout(260); };
const tileLevel = (page, id) => page.locator(`.tile-${id}`).getAttribute('data-level');
const tapTile = async (page, id, times = 1) => { for (let i = 0; i < times; i++) { await page.locator(`.tile-${id} .habit-main`).click(); await page.waitForTimeout(60); } };
const count = (page, id) => page.locator(`.tile-${id} .habit-count`).textContent();
async function longPress(page, locator) { const box = await locator.boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up(); await page.waitForTimeout(100); }
const closeTopSheet = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(260); };
const isoIn = (page, n) => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);
const back = async (page) => { await page.locator('.panel.open .back-btn').click(); await page.waitForTimeout(260); };
const tapBackdrop = async (page) => { await page.locator('.sheet-layer.open .sheet-backdrop').last().click({ position: { x: 20, y: 12 } }); await page.waitForTimeout(260); };

async function swipeLeft(page, rowLocator, fraction = 0.8) {
  const box = await rowLocator.boundingBox();
  const y = box.y + box.height / 2;
  const x0 = box.x + box.width - 10;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i++) await page.mouse.move(x0 - (box.width * fraction * i) / steps, y);
  await page.mouse.up();
  await page.waitForTimeout(350);
}

const { ctx, page } = await newPage();
// Local-profile mode for these tests: serve config.js with an empty client ID.
await ctx.route('**/config.js', async (route) => {
  const body = (await readFile(join(ROOT, 'config.js'), 'utf8')).replace(/GOOGLE_CLIENT_ID = "[^"]*"/, 'GOOGLE_CLIENT_ID = ""');
  await route.fulfill({ body, contentType: 'text/javascript' });
});
currentPage = page;
await page.goto(BASE);
await page.waitForSelector('.tile');

await step('home: date, Events and Tasks cards (full width), four habit tiles, no overflow', async () => {
  await shot(page, '01-home');
  const vp = page.viewportSize();
  const boxes = await page.locator('.tile').evaluateAll((els) => els.map((e) => ({ id: e.dataset.id, ...e.getBoundingClientRect().toJSON() })));
  assert.deepEqual(boxes.map((b) => b.id), ['events', 'tasks', 'french', 'god', 'water', 'meditation', 'exercise', 'finished']);
  const [ev, ta, fr, go, wa, me, ex, fi] = boxes;
  assert.ok(Math.abs(ev.width - ta.width) < 1 && ev.width > 2 * wa.width, 'Events and Tasks take two squares');
  assert.ok(ev.height < ta.height, 'Events is smaller than Tasks');
  assert.ok(Math.abs(fr.top - go.top) < 1 && fr.height < wa.height / 1.5, 'French and God: thin bars side by side');
  assert.ok(ev.bottom <= ta.top && ta.bottom <= fr.top && fr.bottom <= wa.top, 'Events, Tasks, reminders, then habits');
  assert.ok(Math.abs(wa.top - me.top) < 1 && Math.abs(ex.top - fi.top) < 1 && ex.top > wa.top, '2 x 2 habits');
  const bottom = Math.max(...boxes.map((t) => t.bottom));
  assert.ok(bottom <= vp.height, `tiles bottom ${bottom} of ${vp.height}`);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(sw <= vp.width, 'no horizontal overflow');
  assert.deepEqual(await page.locator('.tile-label').allTextContents(), ['Events', 'Tasks', 'French', 'God', 'Water', 'Meditation', 'Exercise', 'Finished']);
  assert.equal(await page.locator('.home-date').count(), 1);
  for (const gone of ['Shopping', 'Meals', 'Notes', 'Waste/Boost', 'Habits']) {
    assert.equal(await page.getByRole('button', { name: `Open ${gone}`, exact: true }).count(), 0, `${gone} removed`);
  }
});

await step('exercise and meditation: tap from home up to 3, grey to green, long press takes one back, section shows calendar and undo', async () => {
  for (const id of ['exercise', 'meditation']) {
    assert.equal(await tileLevel(page, id), '0');
    assert.equal(await count(page, id), '0/3');
    await tapTile(page, id, 4);
    assert.equal(await page.locator('.panel.open').count(), 0, 'a tap opens nothing');
    assert.equal(await tileLevel(page, id), '3');
    assert.equal(await count(page, id), '3/3');
    await longPress(page, page.locator(`.tile-${id} .habit-main`));
    assert.equal(await count(page, id), '2/3');
    assert.equal(await tileLevel(page, id), '2');
  }
  await shot(page, '02-home-habits');
  await openSection(page, 'Exercise');
  const p = page.locator('#p-exercise');
  assert.equal(await p.locator('.daily-day.today .mark').count(), 1);
  assert.equal(await p.locator('.week-day').count(), 7);
  assert.equal(await p.locator('.week-day.today .week-num').textContent(), '2');
  assert.equal(await p.locator('.streak').textContent(), '1-day streak');
  await p.locator('.done-btn').click();
  assert.ok(await p.locator('.done-btn').isDisabled());
  await shot(page, '03-exercise');
  await p.getByRole('button', { name: 'Undo' }).click();
  await back(page);
  assert.equal(await count(page, 'exercise'), '2/3');
  await page.reload(); await page.waitForSelector('.tile');
  assert.equal(await count(page, 'exercise'), '2/3');
  assert.equal(await count(page, 'meditation'), '2/3');
});

await step('exercise: old Habits data becomes Exercise; Sundays do not break the streak', async () => {
  const days = await page.evaluate(() => {
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const out = [];
    const d = new Date();
    for (let i = 1; out.length < 8; i++) {
      const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
      out.push({ date: iso(x), sunday: x.getDay() === 0 });
    }
    return out;
  });
  // Every day of the last 8 except Sundays, stored as old "habits" check-ins.
  const done = days.filter((d) => !d.sunday);
  await page.evaluate((done) => {
    const k = 'daybook:v1:local:data';
    const data = JSON.parse(localStorage.getItem(k));
    data.checkins = data.checkins.filter((c) => c.kind !== 'exercise');
    for (const d of done) data.checkins.push({ id: `habits:${d.date}`, kind: 'habits', date: d.date, count: 1, createdAt: 1, updatedAt: 1 });
    localStorage.setItem(k, JSON.stringify(data));
  }, done);
  await page.reload(); await page.waitForSelector('.tile');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('daybook:v1:local:data')).checkins);
  assert.equal(stored.filter((c) => c.kind === 'habits' && !c.deletedAt).length, 0, 'old habits migrated');
  assert.equal(stored.filter((c) => c.kind === 'exercise' && !c.deletedAt).length, done.length);
  await openSection(page, 'Exercise');
  assert.equal(await page.locator('#p-exercise .streak').textContent(), `${done.length}-day streak · keep it going today`);
  await back(page);
});

await step('finished: tap as many times as wanted, count per day in the calendar', async () => {
  assert.equal(await count(page, 'finished'), '0');
  await tapTile(page, 'finished', 7);
  assert.equal(await count(page, 'finished'), '7');
  assert.equal(await tileLevel(page, 'finished'), '3');
  await openSection(page, 'Finished');
  const p = page.locator('#p-finished');
  assert.equal(await p.locator('.daily-day.today .mark-big').textContent(), '7');
  assert.equal(await p.locator('.done-sub').textContent(), '7 finished today');
  await p.locator('.done-btn').click();
  assert.equal(await p.locator('.done-sub').textContent(), '8 finished today');
  await shot(page, '04-finished');
  await back(page);
  assert.equal(await count(page, 'finished'), '8');
});

await step('French and God: tap to count, brighter each time, calendar count, editable name and phrase', async () => {
  assert.equal(await count(page, 'french'), '0');
  assert.equal(await page.locator('.tile-god .remind-sub').textContent(), 'Live giving thanks to God');
  await tapTile(page, 'french', 3);
  await tapTile(page, 'god', 6);
  assert.equal(await count(page, 'french'), '3');
  assert.equal(await count(page, 'god'), '6');
  const bg = (id) => page.locator(`.tile-${id}`).evaluate((e) => e.style.background);
  const g6 = await bg('god');
  await tapTile(page, 'god');
  assert.notEqual(await bg('god'), g6, 'one more tap, brighter');
  await shot(page, '07-reminders');
  // A finger tap near the right end of the bar opens the section (not just the exact arrow centre).
  const gb = await page.locator('.tile-god').boundingBox();
  await page.touchscreen.tap(gb.x + gb.width - 12, gb.y + gb.height - 6);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#p-god.open').count(), 1, 'God opens from the bar end');
  await back(page);
  const fb = await page.locator('.tile-french').boundingBox();
  await page.touchscreen.tap(fb.x + fb.width - 26, fb.y + 4);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#p-french.open').count(), 1, 'French opens from the bar end');
  await back(page);
  assert.equal(await count(page, 'god'), '7', 'opening adds nothing');
  await openSection(page, 'God');
  const p = page.locator('#p-god');
  assert.equal(await p.locator('.daily-day.today .mark-big').textContent(), '7');
  assert.equal(await p.locator('.remind-note').textContent(), 'Live giving thanks to God');
  await p.getByRole('button', { name: 'Edit' }).click();
  await page.waitForTimeout(300);
  const f = page.locator('.sheet').last();
  await f.locator('input').nth(0).fill('Gratitude');
  await f.locator('input').nth(1).fill('Thank God for today');
  await f.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#p-god .panel-title').textContent(), 'Gratitude');
  assert.equal(await p.locator('.remind-note').textContent(), 'Thank God for today');
  await back(page);
  assert.equal(await page.locator('.tile-god .tile-label').textContent(), 'Gratitude');
  await page.reload(); await page.waitForSelector('.tile');
  assert.equal(await page.locator('.tile-god .remind-sub').textContent(), 'Thank God for today');
  await longPress(page, page.locator('.tile-french .habit-main'));
  assert.equal(await count(page, 'french'), '2');
});

await step('water: tap fills one glass, 5 = full, long press takes one back, arrow opens the section', async () => {
  assert.equal(await count(page, 'water'), '0/5');
  const bg = () => page.locator('.tile-water').evaluate((e) => getComputedStyle(e).backgroundImage + getComputedStyle(e).backgroundColor);
  const grey = await page.locator('.tile-exercise').evaluate((e) => getComputedStyle(e).backgroundImage + getComputedStyle(e).backgroundColor);
  assert.equal(await bg(), grey, 'grey before the first glass');
  await tapTile(page, 'water');
  assert.notEqual(await bg(), grey, 'blue from the first glass');
  await tapTile(page, 'water', 5);
  assert.equal(await count(page, 'water'), '5/5');
  assert.equal(await tileLevel(page, 'water'), '3');
  await longPress(page, page.locator('.tile-water .habit-main'));
  assert.equal(await count(page, 'water'), '4/5');
  await openSection(page, 'Water');
  assert.equal(await page.locator('#p-water .week-day.today .week-num').textContent(), '4');
  assert.equal(await page.locator('#p-water .streak').textContent(), '1-day streak');
  assert.equal(await page.locator('#p-water .daily-day.today .mark-big').textContent(), '4');
  await shot(page, '06-water');
  await back(page);
});

await step('events card: today on the home screen, delete from there, next event when nothing today, add with +', async () => {
  const [past, today, d2] = await Promise.all([-1, 0, 2].map((n) => isoIn(page, n)));
  await page.evaluate((events) => {
    const k = 'daybook:v1:local:data';
    const d = JSON.parse(localStorage.getItem(k) || '{"version":1}');
    d.events = events;
    localStorage.setItem(k, JSON.stringify(d));
  }, [
    { id: 'p', title: 'Old', date: past, time: '', createdAt: 1, updatedAt: 1 },
    { id: 'e2', title: 'Soon', date: d2, time: '', createdAt: 2, updatedAt: 2 },
    { id: 'a', title: 'Gym class', date: today, time: '18:00', createdAt: 3, updatedAt: 3 },
    { id: 'b', title: 'Dentist', date: today, time: '09:30', createdAt: 4, updatedAt: 4 },
  ]);
  await page.reload(); await page.waitForSelector('.tile');
  const card = page.locator('.tile-events');
  assert.deepEqual(await card.locator('.row-title').allTextContents(), ['Dentist', 'Gym class']);
  assert.ok(await card.locator('.card-dot').isHidden());
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('daybook:v1:local:data')).events);
  assert.ok(stored.find((e) => e.id === 'p').deletedAt, 'past event deleted');
  await card.getByRole('button', { name: 'Delete Dentist' }).click();
  await card.getByRole('button', { name: 'Delete Gym class' }).click();
  assert.equal(await card.locator('.row-title').count(), 0);
  assert.match(await card.locator('.card-empty').textContent(), /Nothing today.*Soon/);
  assert.ok(await card.locator('.card-dot').isVisible(), 'yellow dot: event in 2 days');
  await card.getByRole('button', { name: 'Add event' }).click();
  await page.waitForTimeout(300);
  const f = page.locator('.sheet').last();
  await f.locator('input[type=text]').fill('Lunch with Ana');
  await f.getByRole('button', { name: 'Add' }).click();
  await page.waitForTimeout(300);
  assert.deepEqual(await card.locator('.row-title').allTextContents(), ['Lunch with Ana']);
});

await step('tasks card: the 3 most important on the home screen, tick them off there, add with +', async () => {
  await page.evaluate(() => {
    const k = 'daybook:v1:local:data';
    const d = JSON.parse(localStorage.getItem(k));
    d.tasks = [
      { id: 't5', name: 'Low', priority: 5, due: '2030-01-01', createdAt: 1, updatedAt: 1 },
      { id: 't1', name: 'Top', priority: 1, due: '2030-01-01', createdAt: 2, updatedAt: 2 },
      { id: 't2', name: 'Second', priority: 2, due: '2030-01-01', createdAt: 3, updatedAt: 3 },
      { id: 't3', name: 'Third', priority: 3, due: '2020-01-01', createdAt: 4, updatedAt: 4 },
    ];
    localStorage.setItem(k, JSON.stringify(d));
  });
  await page.reload(); await page.waitForSelector('.tile');
  const card = page.locator('.tile-tasks');
  assert.deepEqual(await card.locator('.row-title').allTextContents(), ['Top', 'Second', 'Third', 'Low']);
  assert.equal(await card.locator('.row-due.overdue').count(), 1);
  assert.equal(await card.locator('.card-more').count(), 0);
  await shot(page, '05-home-cards');
  await card.getByRole('button', { name: 'Complete Top' }).click();
  await page.waitForTimeout(500);
  assert.deepEqual(await card.locator('.row-title').allTextContents(), ['Second', 'Third', 'Low']);
  await page.evaluate(() => {
    const k = 'daybook:v1:local:data';
    const d = JSON.parse(localStorage.getItem(k));
    for (let i = 0; i < 3; i++) d.tasks.push({ id: `x${i}`, name: `Extra ${i}`, priority: 4, due: '2030-01-01', createdAt: 10 + i, updatedAt: 10 + i });
    localStorage.setItem(k, JSON.stringify(d));
  });
  await page.reload(); await page.waitForSelector('.tile');
  assert.equal(await card.locator('.row-title').count(), 4);
  assert.equal(await card.locator('.card-more').textContent(), '+2 more');
  const tomb = await page.evaluate(() => JSON.parse(localStorage.getItem('daybook:v1:local:data')).tasks.find((t) => t.id === 't1').deletedAt);
  assert.ok(tomb, 'completed task is gone for good');
  await card.getByRole('button', { name: 'Add task' }).click();
  await page.waitForTimeout(300);
  const s = page.locator('.sheet').last();
  await s.locator('input[type=text]').fill('Urgent');
  await s.getByRole('radio', { name: '1' }).click();
  await s.getByRole('button', { name: 'Add' }).click();
  await page.waitForTimeout(300);
  assert.equal(await card.locator('.row-title').first().textContent(), 'Urgent');
  await openSection(page, 'Tasks');
  assert.equal(await page.locator('#p-tasks .row-text').count(), 7);
  await back(page);
  await page.evaluate(() => {
    const k = 'daybook:v1:local:data';
    const d = JSON.parse(localStorage.getItem(k));
    d.tasks = []; d.events = [];
    localStorage.setItem(k, JSON.stringify(d));
  });
});

await step('events: month grid (Mon first), add from day sheet, dot, list view, swipe-delete', async () => {
  await openSection(page, 'Events');
  assert.equal(await page.locator('.wd').first().textContent(), 'Mon');
  assert.equal(await page.locator('#p-events .day.today').count(), 1);
  await page.locator('#p-events .day.today').click();
  await page.waitForTimeout(250);
  await page.locator('.sheet').getByRole('button', { name: 'Add event' }).click();
  await page.waitForTimeout(250);
  const f = page.locator('.sheet').last();
  await f.locator('input[type=text]').fill('Dentist');
  await f.locator('input[type=time]').fill('09:30');
  await f.getByRole('button', { name: 'Add' }).click();
  await page.waitForTimeout(300);
  assert.deepEqual(await page.locator('.sheet .row-text').allTextContents(), ['Dentist']);
  await tapBackdrop(page);
  assert.equal(await page.locator('#p-events .day.today .dot').count(), 1);
  // add from bottom + with a later date
  await page.getByRole('button', { name: 'Add event', exact: true }).last().click();
  await page.waitForTimeout(250);
  const f2 = page.locator('.sheet').last();
  await f2.locator('input[type=text]').fill('Trip');
  const later = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 9); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  await f2.locator('input[type=date]').fill(later);
  await f2.getByRole('button', { name: 'Add' }).click();
  await page.waitForTimeout(300);
  await shot(page, '09-events-month');
  await page.getByRole('tab', { name: 'List' }).click();
  assert.equal(await page.locator('.group-title').count(), 2);
  assert.equal(await page.locator('.group-title').first().textContent(), 'Today');
  await shot(page, '10-events-list');
  await swipeLeft(page, page.locator('.event-list .swipe-row').first());
  assert.deepEqual(await page.locator('.event-list .row-text').allTextContents(), ['Trip']);
  await back(page);
});

await step('tasks: sorting, overdue colour, completion removes forever', async () => {
  await openSection(page, 'Tasks');
  const add = async (name, prio, due) => {
    await page.getByRole('button', { name: 'Add task' }).click();
    await page.waitForTimeout(250);
    const s = page.locator('.sheet').last();
    await s.locator('input[type=text]').fill(name);
    await s.getByRole('radio', { name: String(prio) }).click();
    if (due) await s.locator('input[type=date]').fill(due);
    if (name === 'Pay rent') await shot(page, '11-task-form');
    await s.getByRole('button', { name: 'Add' }).click();
    await page.waitForTimeout(250);
  };
  await add('Pay rent', 2, null);
  await add('Call mum', 1, '2030-01-01');
  await add('Old thing', 2, '2020-05-05');
  assert.deepEqual(await page.locator('#p-tasks .row-text').allTextContents(), ['Call mum', 'Old thing', 'Pay rent']);
  assert.equal(await page.locator('#p-tasks .task-due.overdue').count(), 1);
  await shot(page, '12-tasks');
  await page.getByRole('button', { name: 'Complete Old thing' }).click();
  await page.waitForTimeout(400);
  assert.deepEqual(await page.locator('#p-tasks .row-text').allTextContents(), ['Call mum', 'Pay rent']);
  await page.reload(); await page.waitForSelector('.tile');
  await openSection(page, 'Tasks');
  assert.deepEqual(await page.locator('#p-tasks .row-text').allTextContents(), ['Call mum', 'Pay rent']);
  const tomb = await page.evaluate(() => JSON.parse(localStorage.getItem('daybook:v1:local:data')).tasks.filter((t) => t.deletedAt).length);
  assert.equal(tomb, 1, 'tombstone stored');
  await back(page);
});

await step('keyboard: a closing sheet never takes focus from the next one', async () => {
  // Tasks: add one, then tap + again straight away.
  await openSection(page, 'Tasks');
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.locator('.sheet').last().locator('input[type=text]').fill('Quick one');
  await page.locator('.sheet').last().getByRole('button', { name: 'Add' }).click();
  await page.waitForTimeout(50);
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.waitForTimeout(400);
  const active = await page.evaluate(() => ({ tag: document.activeElement.tagName, inSheet: Boolean(document.activeElement.closest('.sheet-layer.open')) }));
  assert.deepEqual(active, { tag: 'INPUT', inSheet: true }, 'new task field keeps focus');
  await page.locator('.sheet-layer.open .sheet').last().locator('input[type=text]').fill('Second');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(260);
  assert.ok((await page.locator('#p-tasks .row-text').allTextContents()).includes('Second'));
  await back(page);
});

await step('toast: shown again right after hiding stays visible', async () => {
  const hidden = await page.evaluate(async () => {
    const ui = await import('./js/ui.js');
    ui.showToast('One');
    ui.hideToast();
    ui.showToast('Two');
    await new Promise((r) => setTimeout(r, 300));
    const t = document.getElementById('toast');
    const res = t.hidden;
    ui.hideToast();
    return res;
  });
  assert.equal(hidden, false);
});

await step('account sheet (local profile) and export', async () => {
  await page.getByRole('button', { name: 'Account' }).click();
  await page.waitForTimeout(250);
  assert.ok(await page.locator('.sheet').getByText('Local profile').isVisible());
  await page.getByRole('button', { name: 'Export backup' }).click();
  await page.waitForTimeout(200);
  const json = JSON.parse(await page.locator('.export-out textarea').inputValue());
  assert.equal(json.version, 1);
  await shot(page, '14-account-local');
  await tapBackdrop(page);
});

await step('import backup merges without deleting', async () => {
  await page.getByRole('button', { name: 'Account' }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Import backup' }).click();
  await page.waitForTimeout(250);
  const backup = { version: 1, tasks: [{ id: 'imp1', name: 'Imported', priority: 1, due: '2030-01-01', createdAt: 1, updatedAt: 1 }, { id: 'imp2', name: 'X', priority: 1, due: '2030-01-01', createdAt: 1, updatedAt: 2, deletedAt: 2 }] };
  await page.locator('.sheet').last().locator('textarea').fill(JSON.stringify(backup));
  await page.locator('.sheet').last().getByRole('button', { name: 'Import' }).click();
  await page.waitForTimeout(250);
  await page.locator('.sheet').last().getByRole('button', { name: 'Import' }).click();
  await page.waitForTimeout(450);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await openSection(page, 'Tasks');
  const names = await page.locator('#p-tasks .row-text').allTextContents();
  assert.ok(names.includes('Imported') && !names.includes('X'), names.join(','));
  await back(page);
});

await step('offline load through the service worker', async () => {
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 10000 });
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('.tile', { timeout: 5000 });
  await openSection(page, 'Tasks');
  assert.ok((await page.locator('#p-tasks .row-text').count()) >= 1);
  await ctx.setOffline(false);
});
await ctx.close();
currentPage = null;

// ---- Signed-in mode, with a fake session seeded for tests only ----
await step('signed-in: remembered account opens instantly offline; namespaces are separate', async () => {
  const { ctx: c2, page: p2 } = await newPage();
  await c2.route('**/config.js', async (route) => {
    const body = (await readFile(join(ROOT, 'config.js'), 'utf8')).replace(/GOOGLE_CLIENT_ID = "[^"]*"/, 'GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com"');
    await route.fulfill({ body, contentType: 'text/javascript' });
  });
  await c2.route(/google|googleapis/, (route) => route.abort());
  await p2.goto(BASE);
  await p2.waitForSelector('#signin:not([hidden])');
  assert.ok(await p2.getByRole('button', { name: 'Sign in with Google' }).isVisible());
  await shot(p2, '15-signin');
  await p2.evaluate(() => {
    localStorage.setItem('daybook:v1:account', JSON.stringify({ sub: 'test-sub-1', email: 'test@example.com', name: 'Test User', picture: '' }));
    localStorage.setItem('daybook:v1:test-sub-1:data', JSON.stringify({ version: 1, tasks: [{ id: 's1', name: 'Seeded', priority: 1, due: '2030-01-01', createdAt: 1, updatedAt: 1 }] }));
    localStorage.setItem('daybook:v1:local:data', JSON.stringify({ version: 1, tasks: [{ id: 'l1', name: 'Local only', priority: 1, due: '2030-01-01', createdAt: 1, updatedAt: 1 }] }));
  });
  await p2.reload();
  await p2.waitForSelector('.tile');
  assert.ok(await p2.locator('#signin').isHidden());
  await openSection(p2, 'Tasks');
  assert.deepEqual(await p2.locator('#p-tasks .row-text').allTextContents(), ['Seeded']);
  await back(p2);
  await p2.getByRole('button', { name: 'Account' }).click();
  await p2.waitForTimeout(400);
  assert.ok(await p2.locator('.sheet').getByText('test@example.com').isVisible());
  await p2.waitForFunction(() => document.querySelector('.sync-status')?.textContent === 'Sync paused', null, { timeout: 20000 });
  assert.ok(await p2.locator('.sheet').getByRole('button', { name: 'Reconnect' }).isVisible());
  await shot(p2, '16-account-signed-in');
  await c2.close();
});

await step('habits reset at local midnight', async () => {
  const { ctx: c3, page: p3 } = await newPage();
  await c3.route('**/config.js', async (route) => {
    const body = (await readFile(join(ROOT, 'config.js'), 'utf8')).replace(/GOOGLE_CLIENT_ID = "[^"]*"/, 'GOOGLE_CLIENT_ID = ""');
    await route.fulfill({ body, contentType: 'text/javascript' });
  });
  // Saturday 5 December 2026, just before midnight: the next day is a Sunday.
  await p3.clock.install({ time: new Date(2026, 11, 5, 23, 58, 0) });
  await p3.goto(BASE); await p3.waitForSelector('.tile');
  await tapTile(p3, 'exercise', 2);
  await tapTile(p3, 'water');
  await tapTile(p3, 'finished', 3);
  assert.equal(await tileLevel(p3, 'exercise'), '2');
  assert.equal(await count(p3, 'water'), '1/5');
  assert.equal(await count(p3, 'finished'), '3');
  assert.equal(await p3.locator('.home-day').textContent(), 'Saturday');
  await p3.clock.runFor(3 * 60_000);
  assert.equal(await p3.locator('.home-day').textContent(), 'Sunday');
  assert.equal(await tileLevel(p3, 'exercise'), '0');
  assert.equal(await count(p3, 'water'), '0/5');
  assert.equal(await count(p3, 'finished'), '0');
  await openSection(p3, 'Exercise');
  assert.ok(await p3.locator('#p-exercise .done-btn').isEnabled());
  assert.equal(await p3.locator('#p-exercise .streak').textContent(), '1-day streak · keep it going today');
  await back(p3);
  // Skip Sunday entirely: on Monday the streak is still alive.
  await p3.clock.runFor(24 * 60 * 60_000);
  await openSection(p3, 'Exercise');
  assert.equal(await p3.locator('#p-exercise .streak').textContent(), '1-day streak · keep it going today');
  await back(p3);
  await c3.close();
});

await browser.close();
server.close();
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
