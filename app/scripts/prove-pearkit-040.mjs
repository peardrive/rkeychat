// A walk through the conversation on the live dev page (the fake daemon), after the move to PearKit 0.4.0: phone
// (402x874, touch, dark) and computer (1280x820). Every step leaves a screenshot; any page error fails the run.
//   VITE_MOCK=1 VITE_THEME=dark npx vite --port 5193   then   node scripts/prove-pearkit-040.mjs [base] [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://127.0.0.1:5193/app/';
const OUT = process.argv[3] ?? path.resolve('screens/pearkit-040');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const problems = [];
const steps = [];

async function run(name, ctxOpts, walk) {
  const ctx = await browser.newContext({ ...ctxOpts, colorScheme: 'dark' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (e) => problems.push(`${name}: pageerror ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${name}: console ${m.text().slice(0, 300)}`);
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const shot = async (step) => {
    const file = path.join(OUT, `${name}-${step}.png`);
    await page.screenshot({ path: file });
    steps.push(file);
  };
  const tap = async (loc) => (ctxOpts.hasTouch ? loc.tap() : loc.click());
  const step = async (label, fn) => {
    try {
      await fn();
    } catch (e) {
      problems.push(`${name}: step "${label}" failed: ${(e).message.split('\n')[0]}`);
      await shot(`FAILED-${label}`).catch(() => {});
      await page.keyboard.press('Escape').catch(() => {});
    }
  };
  await walk({ page, shot, tap, step });
  await ctx.close();
}

async function walk({ page, shot, tap, step }, phone) {
  await shot('01-home');
  await step('open conversation', async () => {
    if (phone) {
      const chats = page.getByRole('tab', { name: 'Chats' }).or(page.getByRole('button', { name: 'Chats' })).first();
      if (await chats.count()) await tap(chats);
      await page.waitForTimeout(500);
    } else {
      const projects = page.getByRole('radio', { name: 'Projects' });
      if (await projects.count()) await projects.click();
      await page.waitForTimeout(300);
    }
    await tap(page.getByText('Redesign the share row').first());
    await page.waitForTimeout(900);
    await shot('02-conversation');
  });
  await step('actions under messages', async () => {
    const react = page.getByRole('button', { name: 'React', exact: true });
    const replies = page.getByRole('button', { name: 'Reply', exact: true });
    if (!(await react.count()) || !(await replies.count())) throw new Error(`no set under the messages (React ${await react.count()}, Reply ${await replies.count()})`);
    await tap(react.last());
    await page.waitForTimeout(400);
    await shot('03-reaction-pill');
    const heart = page.getByRole('menuitem', { name: 'Heart' }).first();
    if (!(await heart.count())) throw new Error('the pill has no heart');
    await tap(heart);
    await page.waitForTimeout(500);
    await shot('04-reacted');
  });
  await step('delete my message', async () => {
    const del = page.getByRole('button', { name: 'Delete', exact: true });
    if (!(await del.count())) throw new Error('no Delete under any message');
    await tap(del.last());
    await page.waitForTimeout(200);
    await shot('05-delete-armed');
    await tap(page.getByRole('button', { name: 'Press again to delete' }).first());
    await page.waitForTimeout(600);
    if (!(await page.getByText('Message removed').count())) throw new Error('the message was not removed');
    await shot('06-deleted');
  });
  await step('add stack', async () => {
    const add = page.getByRole('button', { name: 'Add to the message' }).first();
    await tap(add);
    await page.waitForTimeout(700);
    await shot('07-add-stack');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  });
  await step('mic', async () => {
    const mic = page.getByTestId('speak-mic').first();
    if (!(await mic.count())) throw new Error('no mic');
    await tap(mic);
    await page.waitForTimeout(1500);
    await shot('08-mic-listening');
    const stop = page.getByRole('button', { name: 'Stop listening' }).first();
    if (await stop.count()) await tap(stop);
    await page.waitForTimeout(1200);
    await shot('09-mic-words');
  });
  await step('type and send', async () => {
    const field = page.getByRole('textbox', { name: /^Message / }).first();
    await field.fill('Hello @rkeychat, see https://example.org/page and the share row.');
    await shot('10-typed');
    await tap(page.getByRole('button', { name: 'Send', exact: true }).first());
    await page.waitForTimeout(800);
    await shot('11-sent');
  });
  await step('long message', async () => {
    const back = page.getByRole('button', { name: 'Back' }).first();
    if (phone && (await back.count())) {
      await tap(back);
      await page.waitForTimeout(500);
    }
    await tap(page.getByText('The long one').first());
    await page.waitForTimeout(900);
    // a post far taller than half the window folds
    const long = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a very long post, to fold.`).join('\n');
    await page.getByRole('textbox', { name: /^Message / }).first().fill(long);
    await tap(page.getByRole('button', { name: 'Send', exact: true }).first());
    await page.waitForTimeout(1200);
    await shot('12-long-folded');
    const more = page.locator('[data-testid^="message-more-"]').first();
    if (!(await more.count())) throw new Error('no folded message with Show more');
    await tap(more);
    await page.waitForTimeout(500);
    await shot('13-long-open');
  });
  await step('a dialog', async () => {
    const menu = phone ? page.getByTestId('glass-conv-menu') : page.getByRole('button', { name: /actions$/ }).first();
    await tap(menu.first());
    await page.waitForTimeout(600);
    await shot('14-dialog-or-menu');
    if (!phone) {
      await tap(page.getByRole('menuitem', { name: 'Rename' }).first());
      await page.waitForTimeout(600);
      await shot('14b-dialog');
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  });
  await step('settings', async () => {
    const settings = page.getByRole('tab', { name: /settings/i }).first();
    await tap(settings);
    await page.waitForTimeout(700);
    await shot('15-settings');
  });
}

await run('phone', { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, (t) => walk(t, true));
await run('desktop', { viewport: { width: 1280, height: 820 } }, (t) => walk(t, false));
// the dev page's proposals still open, `messages` among them (its looks are drawn by RoomMessage)
for (const id of ['messages', 'speak', 'glass', 'buttons']) {
  await run(`proposal-${id}`, { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, async ({ page, shot, tap, step }) => {
    await page.goto(`${BASE}?proposal=${id}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await step('open', async () => {
      const chats = page.getByRole('tab', { name: 'Chats' }).or(page.getByRole('button', { name: 'Chats' })).first();
      if (await chats.count()) await tap(chats);
      await page.waitForTimeout(400);
      await tap(page.getByText('Redesign the share row').first());
      await page.waitForTimeout(900);
      await shot('conversation');
    });
  });
}
await browser.close();
console.log(steps.length, 'screenshots in', OUT);
console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'no page errors, every step done');
process.exit(problems.length ? 1 : 0);
