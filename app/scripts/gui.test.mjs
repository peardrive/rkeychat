// The shell's basic chat interactions, driven in a real browser against the mock daemon (VITE_MOCK=1), the way a
// person uses them: open a conversation, send, the keyboard coming up, reading older messages while a reply
// arrives, the projects page. Runs on the Mac Mini bench (quick-rkeychat.sh) and here: `npm run test:gui`.
// Each test starts its own page; the Vite server is one per run, on a port of its own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
process.chdir(path.join(here, '..')); // Tailwind's content globs are relative to the working directory: run from app/ wherever we were started
// the QR encoder PearKit's QRCode uses, from PearKit's own modules (the app takes it through PearKit too)
const qrcode = createRequire(path.join(here, '../../../pearkit--projects-shell/package.json'))('qrcode-generator');
const PORT = Number(process.env.GUI_PORT || 5199);
const PHONE = { width: 390, height: 844 };
const KEYBOARD = 336; // what an iPhone keyboard takes

let server, browser;
before(async () => {
  process.env.VITE_MOCK = '1';
  server = await createServer({ configFile: path.join(here, '../vite.config.ts'), root: path.join(here, '..'), server: { port: PORT, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function open({ phone = true, query = '', init } = {}) {
  const ctx = await browser.newContext(phone ? { viewport: PHONE, isMobile: true, hasTouch: true, colorScheme: 'dark' } : { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/app/${query}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  return { page, ctx, errors };
}

// what can be done with a row of the account tree is behind its three dots (2026-12-11)
async function rowMenu(page, row, item) {
  await page.getByRole('button', { name: `More for ${row}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

const box = async (loc) => {
  const b = await loc.boundingBox();
  assert.ok(b, 'the element is on screen');
  return b;
};
const scrollTop = (list) => list.evaluate((el) => el.scrollTop);
const bottomEdgeText = (list) =>
  list.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const node = document.elementFromPoint(r.left + r.width / 2, r.bottom - 3);
    return node?.textContent?.trim().slice(0, 60) ?? '';
  });

// the phone's conversation: Projects in the dock, then a PearDrive thread ("The long one" is taller than any screen)
async function openThread(page, title = 'The long one') {
  await page.getByRole('tab', { name: 'Chats' }).tap();
  await page.waitForTimeout(400);
  await page.getByText(title).first().tap();
  await page.getByLabel('Message PearDrive').waitFor();
  await page.waitForTimeout(600);
}

test('send: the message appears at the bottom, the field clears, the list stays at the end', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    const field = page.getByLabel('Message PearDrive');
    await field.tap();
    await field.fill('Truncate in the middle, please.');
    await page.getByRole('button', { name: 'Send', exact: true }).tap(); // a phone's Return key is a new line

    await page.waitForTimeout(400);
    const list = page.getByLabel('Messages');
    const mine = list.getByText('Truncate in the middle, please.').last();
    const [m, l] = [await box(mine), await box(list)];
    assert.ok(m.y + m.height <= l.y + l.height + 1, 'my message is inside the list, at its bottom');
    assert.ok(l.y + l.height - (m.y + m.height) < 60, `my message sits at the bottom of the list (gap ${Math.round(l.y + l.height - (m.y + m.height))}px)`);
    assert.equal(await field.inputValue(), '', 'the field is empty again');
    // the mock answers a few seconds later; the list follows, since we were at the end
    await page.getByText('mock reply to').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
    const reply = await box(list.getByText('mock reply to').first());
    assert.ok(reply.y + reply.height <= l.y + l.height + 1, 'the reply is visible at the bottom');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('a word with no spaces (a pasted link) wraps inside its bubble instead of running off the screen (2026-11-23)', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    // a web address: it is shown whole. (A pearcore link is two words and a block since 2026-12-11, so it no longer tests this.)
    const link = 'https://example.org/' + 'EmJqNuSyW3a7eBiFnKrPvTzX4b8fCjGoLsQwU1Y5c9gDkHpMtRxV2Z6dAh'.repeat(4);
    await page.getByLabel('Message PearDrive').fill(link);
    await page.getByRole('button', { name: 'Send' }).tap();
    const bubble = page.getByRole('button', { name: /^guy: https:\/\/example/ });
    await bubble.waitFor({ timeout: 4000 });
    const b = await box(bubble);
    assert.ok(b.x >= 0, `the bubble starts on screen (x ${Math.round(b.x)})`);
    assert.ok(b.x + b.width <= PHONE.width, `the bubble ends on screen (right edge ${Math.round(b.x + b.width)} of ${PHONE.width})`);
    assert.ok(b.height > 60, `the link wraps onto several lines (height ${Math.round(b.height)})`);
    const page_w = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.equal(page_w, PHONE.width, 'the page did not grow sideways');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('keyboard: the chat slides up as one piece; the last message stays above the field; nothing jumps', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    const list = page.getByLabel('Messages');
    const field = page.getByLabel('Message PearDrive');
    const before = { top: await scrollTop(list), edge: await bottomEdgeText(list), field: await box(field), list: await box(list) };
    assert.ok(before.edge.length, 'something sits at the bottom edge');
    // the keyboard comes up: the viewport loses its height (what the WebView does; main.tsx follows the visual viewport)
    await page.setViewportSize({ width: PHONE.width, height: PHONE.height - KEYBOARD });
    await page.waitForTimeout(500);
    const after = { top: await scrollTop(list), edge: await bottomEdgeText(list), field: await box(field), list: await box(list) };
    const shrunk = before.list.height - after.list.height;
    assert.ok(shrunk > KEYBOARD - 60, `the list gave up its height to the keyboard (${Math.round(shrunk)}px)`);
    assert.ok(Math.abs(after.top - before.top - shrunk) <= 4, `the scroll moved by exactly the lost height (${Math.round(after.top - before.top)} vs ${Math.round(shrunk)})`);
    assert.equal(after.edge, before.edge, 'the same message sits against the bottom edge');
    assert.ok(after.field.y + after.field.height <= PHONE.height - KEYBOARD + 1, 'the field is above the keyboard');
    // and back down: the same place again
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(500);
    assert.ok(Math.abs((await scrollTop(list)) - before.top) <= 4, 'back where it was');
    assert.equal(await bottomEdgeText(list), before.edge);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('reading older messages: the keyboard keeps the same message at the bottom edge; a reply does not move the view', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    const list = page.getByLabel('Messages');
    const field = page.getByLabel('Message PearDrive');
    // a message goes out first, so a reply is on its way while we read
    await field.tap();
    await field.fill('One more thing.');
    await page.getByRole('button', { name: 'Send', exact: true }).tap();
    await page.waitForTimeout(900); // the daemon's echo of my message replaces the pending row, and my own messages always show
    const max = await list.evaluate((el) => el.scrollHeight - el.clientHeight);
    assert.ok(max > 300, `the conversation is taller than the screen (${max}px of scroll)`);
    await list.evaluate((el) => { el.scrollTop = Math.max(0, el.scrollTop - 250); });
    await page.waitForTimeout(200);
    const up = { top: await scrollTop(list), edge: await bottomEdgeText(list) };
    assert.ok(up.top < max - 100, 'we are reading older messages, not at the end');
    await page.setViewportSize({ width: PHONE.width, height: PHONE.height - KEYBOARD });
    await page.waitForTimeout(500);
    assert.equal(await bottomEdgeText(list), up.edge, 'the keyboard did not change what sits at the bottom edge');
    await page.setViewportSize(PHONE);
    await page.waitForTimeout(500);
    // the same message is at the bottom edge again; the offset may differ by the status line that came up meanwhile
    assert.equal(await bottomEdgeText(list), up.edge, 'the keyboard going away keeps the same message at the bottom edge');
    assert.ok(Math.abs((await scrollTop(list)) - up.top) <= 30, 'the keyboard going away puts us back where we were');
    // the reply lands while we read: the view must not move
    await page.getByText('mock reply to').first().waitFor({ state: 'attached', timeout: 8000 });
    await page.waitForTimeout(400);
    // the status line ("@rkeychat is thinking…") coming and going shifts the box by a few px; the reading place, measured
    // from the bottom edge, must not move
    assert.equal(await bottomEdgeText(list), up.edge, 'a reply arriving did not move what we were reading');
    assert.ok(Math.abs((await scrollTop(list)) - up.top) <= 30, `a reply arriving did not move the view (${await scrollTop(list)} vs ${up.top})`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('phone: a project opens from the list and Back returns to it', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    await page.getByRole('button', { name: 'Back' }).first().tap();
    await page.waitForTimeout(400);
    assert.ok(await page.getByText('The long one').first().isVisible(), 'the projects list is back');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('phone: the project pane sets the rounds per message; the line follows (2026-11-23, "set rounds")', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    await page.getByRole('tab', { name: 'Project settings' }).tap();
    await page.locator('[data-project-settings]').waitFor({ timeout: 4000 });
    await page.getByText(/Rounds: 3 rounds per message/).first().waitFor({ timeout: 4000 });
    const field = page.getByRole('textbox', { name: 'Rounds per message' });
    await field.fill('5');
    await page.getByLabel('Rounds').getByRole('button', { name: 'Set' }).last().tap();
    await page.getByText(/Rounds: 5 rounds per message/).first().waitFor({ timeout: 4000 });
    // lifting the limit says so; setting rounds again brings the limit back
    await page.getByRole('button', { name: 'No limit' }).tap();
    await page.getByText(/Rounds: no round limit/).first().waitFor({ timeout: 4000 });
    await field.fill('4');
    await page.getByLabel('Rounds').getByRole('button', { name: 'Set' }).last().tap();
    await page.getByText(/Rounds: 4 rounds per message/).first().waitFor({ timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('desktop: Enter sends, Shift+Enter makes a new line', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByRole('radio', { name: 'Projects' }).click(); // the sidebar opens on Home; the list is one click away
    await page.waitForTimeout(600);
    await page.getByText('The long one').first().click();
    const field = page.getByLabel('Message PearDrive');
    await field.waitFor();
    await field.click();
    await field.type('first line');
    await field.press('Shift+Enter');
    await field.type('second line');
    assert.match(await field.inputValue(), /first line\nsecond line/);
    await field.press('Enter');
    await page.waitForTimeout(300);
    assert.equal(await field.inputValue(), '');
    assert.ok(await page.getByText('second line').last().isVisible());
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('debug note: a bubble at the bottom follows the note to the Mac and goes once it is there; the button shows the Mac connected', async () => {
  const { page, ctx, errors } = await open();
  try {
    await page.getByRole('tab', { name: 'Chats' }).tap();
    await page.waitForTimeout(400);
    const start = page.getByRole('button', { name: /^Start a debug note/ }).first();
    // the dot: the mock's Mac is on the notes space
    assert.match(await start.getAttribute('aria-label'), /macbook is connected/, 'the button says who is connected');
    assert.equal(await page.locator('[data-connection="connected"]').count(), 1, 'a connected dot sits on the button');
    await start.tap();
    await page.waitForTimeout(1200); // two quick taps on one spot would be a double-tap (zoom) on a phone
    await page.getByRole('button', { name: /^Stop the debug note/ }).first().tap();
    // the bubble comes up at the bottom, above the dock, and says the note is on its way
    const bubble = page.locator('[data-sync-state]');
    await bubble.waitFor({ timeout: 3000 });
    const [b, dock] = [await box(bubble), await box(page.getByRole('tab', { name: 'Chats' }))];
    assert.ok(b.y + b.height <= dock.y + 1, `the bubble sits above the dock (bubble bottom ${Math.round(b.y + b.height)}, dock top ${Math.round(dock.y)})`);
    assert.ok(PHONE.height - (b.y + b.height) < 130, `the bubble is right at the bottom (${Math.round(PHONE.height - (b.y + b.height))}px up)`);
    assert.ok(Math.abs(b.x + b.width / 2 - PHONE.width / 2) < 4, 'the bubble is centred');
    assert.match(await bubble.textContent(), /Waiting|Sending|macbook/);
    // it follows the files to the Mac and glows once they are there
    await page.locator('[data-sync-state="sending"]').waitFor({ timeout: 6000 });
    assert.match(await bubble.textContent(), /Sending to macbook/);
    await page.locator('[data-sync-state="synced"]').waitFor({ timeout: 6000 });
    assert.match(await bubble.textContent(), /On macbook/);
    // and goes on its own a few seconds later
    await bubble.waitFor({ state: 'detached', timeout: 8000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the bot\'s profile opens from its picture in the chat; its permission mode, model and provider change from there', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page, /Reading the folder/); // PearDrive › General: the seat @rkeychat has spoken here
    await page.getByRole('button', { name: 'Open rkeychat\'s profile' }).first().tap();
    await page.getByText('Role in this project').waitFor({ timeout: 4000 });
    assert.ok(await page.getByText('Permissions').isVisible(), 'the permission section is on the bot\'s profile');
    assert.match(await page.getByText(/Edits · Default · Claude login/).first().textContent(), /Edits · Default/, 'the line under the name says how it runs');
    const modes = page.getByRole('radiogroup', { name: 'Permission mode' });
    assert.equal(await modes.getByRole('radio', { name: /bypass/i }).count(), 0, 'bypass is never offered');
    await modes.getByRole('radio', { name: 'Ask' }).tap();
    await page.getByText(/Ask · Default · Claude login/).first().waitFor({ timeout: 4000 });
    // the model chips and the provider control
    await page.getByRole('button', { name: 'Opus 5.5' }).tap();
    await page.getByText(/Ask · Opus 5.5 · Claude login/).first().waitFor({ timeout: 4000 });
    await page.getByRole('radiogroup', { name: 'Provider' }).getByRole('radio', { name: 'ppq' }).tap();
    await page.getByText(/Ask · Opus 5.5 · via ppq/).first().waitFor({ timeout: 4000 });
    // Auto: one tap, no limit; then a grant of five turns, with how much is left under the mode
    await modes.getByRole('radio', { name: 'Auto' }).tap();
    await page.getByText(/Auto · Opus 5.5 · via ppq/).first().waitFor({ timeout: 4000 });
    assert.match(await page.getByText(/Now: no limit/).first().textContent(), /no limit/, 'Auto with nothing set runs until switched');
    await page.getByRole('textbox', { name: 'Auto turns' }).fill('5');
    await page.getByRole('button', { name: 'Set' }).last().tap();
    await page.getByText(/Auto \(5 turns\) · Opus 5.5 · via ppq/).first().waitFor({ timeout: 4000 });
    assert.match(await page.getByText(/Now: 5 turns left/).first().textContent(), /5 turns left/, 'the grant and what is left of it');
    // the settings live on the profile only: the conversation shows no line for the request or the host's word
    await page.getByRole('button', { name: 'Back' }).first().tap();
    await page.waitForTimeout(400);
    await openThread(page, /Reading the folder/);
    assert.equal(await page.getByText(/now runs:/).count(), 0, 'no "now runs" line in the chat');
    assert.equal(await page.getByText(/changed @rkeychat's settings/).count(), 0, 'no "changed the settings" line in the chat');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('an agent asks for a permission: the card sits in the conversation; Allow once answers it and the card says who did', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page, /Reading the folder/); // PearDrive › General (its last message) holds the mock's open ask
    const card = page.locator('[data-ask-state="open"]');
    await card.waitFor({ timeout: 4000 });
    assert.match(await card.textContent(), /rkeychat asks for Bash/);
    assert.match(await card.textContent(), /npm run release/);
    assert.match(await card.textContent(), /min left/);
    const allow = card.getByRole('button', { name: 'Allow once' });
    assert.ok(await allow.isVisible(), 'the owner\'s device sees the three answers');
    assert.ok(await card.getByRole('button', { name: 'Refuse' }).isVisible());
    // Needs you lists it too
    await page.getByRole('button', { name: 'Back' }).first().tap();
    await page.getByRole('tab', { name: 'Home' }).tap();
    await page.waitForTimeout(500);
    assert.ok(await page.getByText('asks for Bash').first().isVisible(), 'the ask is in Needs you');
    await openThread(page, /Reading the folder/);
    await page.locator('[data-ask-state="open"]').getByRole('button', { name: 'Allow once' }).tap();
    // answered, the card is gone: the ask is a line of the one fold of what the agent did (2026-12-08), closed
    const fold = page.locator('[data-activity-fold]').last();
    await fold.waitFor({ timeout: 4000 });
    assert.equal(await page.locator('[data-ask-state]').count(), 0, 'no card is left once the ask is answered');
    assert.match(await fold.textContent(), /rkeychat · 1 permission, all allowed/);
    assert.equal(await fold.getAttribute('data-activity-fold'), 'closed');
    await fold.getByRole('button').first().tap();
    await page.waitForTimeout(300);
    assert.equal(await fold.getAttribute('data-activity-fold'), 'open');
    assert.match(await fold.textContent(), /Bash: npm run release.*allowed · guy/s, 'open: one line per item, the ask with its answer');
    const foldBox = await box(fold);
    assert.ok(foldBox.x >= 0 && foldBox.x + foldBox.width <= PHONE.width, 'the block fits the screen');
    // and it left Needs you
    await page.getByRole('button', { name: 'Back' }).first().tap();
    await page.getByRole('tab', { name: 'Home' }).tap();
    await page.waitForTimeout(500);
    assert.equal(await page.getByText('asks for Bash').count(), 0, 'answered: no longer in Needs you');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// First run (2026-11-24, the build for Guy's brother): a computer that was just installed sees the flow instead of the
// shell. `?setup=fresh` puts the mock in that state: no login, no provider, nothing chosen.
async function openFresh({ phone = false } = {}) {
  const ctx = await browser.newContext(phone ? { viewport: PHONE, isMobile: true, hasTouch: true, colorScheme: 'dark' } : { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/app/?setup=fresh`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  return { page, ctx, errors };
}

test('first run: Connect your AI, one step at a time; a key for PPQ connects it; Continue, the folder, Ready, and the shell opens with nothing to set up', async () => {
  const { page, ctx, errors } = await openFresh();
  try {
    assert.ok(await page.getByText('Connect your AI').first().isVisible(), 'the flow stands in for the shell');
    assert.ok(await page.getByText('Step 1 of 3').isVisible());
    const cont = page.getByRole('button', { name: 'Continue' });
    assert.equal(await cont.isEnabled(), false, 'nothing is connected yet: Continue waits');
    // the four ways, Claude first
    const choices = await page.getByRole('radio').allTextContents();
    assert.match(choices[0], /Claude subscription/);
    assert.match(choices[1], /PPQ/);
    assert.match(choices[2], /OpenRouter/);
    assert.match(choices[3], /llama\.cpp/);
    await page.getByRole('radio', { name: 'PPQ' }).click();
    await page.getByLabel('PPQ API key').fill('sk-test-1234');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('Key saved · new bots run on it').waitFor({ timeout: 4000 });
    assert.equal(await cont.isEnabled(), true, 'a ready provider connects the AI');
    await cont.click();
    await page.getByText('Where projects live').waitFor();
    assert.ok(await page.getByText('Step 2 of 3').isVisible());
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText('Ready', { exact: true }).waitFor();
    assert.match(await page.getByLabel('Setup summary').textContent(), /AI: PPQ/);
    await page.getByRole('button', { name: 'Open rKeyChat' }).click();
    await page.getByRole('radio', { name: 'Home' }).waitFor({ timeout: 4000 });
    assert.equal(await page.getByText('Connect your AI').count(), 0, 'connected: no standing notice on Home');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('first run: the Claude login opens the browser and takes a pasted code; Log in appears as who it is', async () => {
  const { page, ctx, errors } = await openFresh();
  try {
    await page.getByRole('radio', { name: 'Claude subscription' }).click();
    await page.getByRole('button', { name: 'Log in with Claude' }).click();
    await page.getByText('Finish in the browser, then paste the code it shows.').waitFor({ timeout: 4000 });
    assert.ok(await page.getByRole('link', { name: /Open the sign-in page/ }).isVisible(), 'the URL is there when the browser did not open');
    await page.getByLabel('Login code').fill('abcd-1234');
    await page.getByRole('button', { name: 'Finish' }).click();
    await page.getByText(/Logged in as ben@example.com/).first().waitFor({ timeout: 4000 });
    assert.equal(await page.getByRole('button', { name: 'Continue' }).isEnabled(), true);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('first run skipped: Home keeps a "Connect your AI" notice that opens the flow again; it closes', async () => {
  const { page, ctx, errors } = await openFresh();
  try {
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.getByText('Where projects live').waitFor();
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.getByText('Ready', { exact: true }).waitFor();
    assert.match(await page.getByLabel('Setup summary').textContent(), /not connected yet/);
    await page.getByRole('button', { name: 'Open rKeyChat' }).click();
    const notice = page.getByRole('button', { name: 'Connect your AI' });
    await notice.first().waitFor({ timeout: 4000 });
    assert.ok((await notice.count()) >= 1, 'the notice stands on Home');
    await notice.first().click();
    await page.getByText('Step 1 of 3').waitFor();
    await page.getByRole('button', { name: 'Close setup' }).click();
    await notice.first().waitFor({ timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('first run on a phone: agents run on a computer, two steps, no folder to pick', async () => {
  const { page, ctx, errors } = await openFresh({ phone: true });
  try {
    await page.getByText('Your AI runs on a computer').waitFor();
    assert.ok(await page.getByText('Step 1 of 2').isVisible());
    await page.getByRole('button', { name: 'Continue' }).tap();
    await page.getByText('Ready', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Open rKeyChat' }).tap();
    await page.getByRole('tab', { name: 'Home' }).waitFor({ timeout: 4000 });
    assert.equal(await page.getByText('Connect your AI').count(), 0, 'a phone gets no agent notice');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('updates: Settings shows the running copy and "Update to 0.3.2"; a version opens its notes and signature; one press downloads and restarts, the sidebar notice following', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    // the sidebar notice is there before Settings is even opened
    const notice = page.getByRole('button', { name: 'Update to 0.3.2' });
    await notice.first().waitFor();
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByText('0.3.1 · build 2026-11-25.1 · abc1234').waitFor();
    await page.getByText('/Applications/rKeyChat.app').first().waitFor();
    assert.equal(await notice.count(), 2, 'the notice in the sidebar and the button in the Updates block');
    // a version's window: notes, and who signed it
    await page.getByRole('button', { name: 'Release notes for 0.3.2' }).click();
    await page.getByText('Signed by the rKeyChat publisher').waitFor();
    await page.getByText(/the previous copy is kept/).waitFor();
    await page.keyboard.press('Escape'); // the release window closes
    await page.getByText('Signed by the rKeyChat publisher').waitFor({ state: 'hidden' });
    // one press: download with progress, then the swap
    await notice.last().click();
    await page.getByText(/Downloading update…|Downloading 0\.3\.2/).first().waitFor({ timeout: 3000 });
    await page.getByText('Restarting…').waitFor({ timeout: 6000 });
    await page.getByText(/Installing 0\.3\.2/).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('updates: a copy on the newest version has no notice and says so in Settings', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  const page = await ctx.newPage();
  try {
    await page.goto(`http://127.0.0.1:${PORT}/app/?updates=none`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByText("You're up to date").waitFor();
    assert.equal(await page.getByRole('button', { name: /^Update to/ }).count(), 0);
  } finally {
    await ctx.close();
  }
});

test('attachments: a picture drops into the conversation as a tile, three as a gallery with the file as a chip; a press opens the viewer, arrows page, Escape closes; the Files tab shows thumbnails and opens the same viewer', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByRole('radio', { name: 'Projects' }).click();
    await page.waitForTimeout(500);
    await page.getByText('Redesign the share row').first().click();
    const tile = page.getByRole('button', { name: 'Open share-row.png' });
    await tile.waitFor();
    await page.getByRole('button', { name: 'Open row-a.png' }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Open measurements.pdf' }).isVisible(), 'the pdf is a chip');
    assert.ok((await page.locator('[style*="data:image/png"], img[src^="data:image/png"]').count()) >= 4, 'the pictures themselves are on the tiles');
    await tile.click();
    await page.getByLabel(/^Viewing share-row\.png/).waitFor();
    await page.keyboard.press('ArrowRight');
    await page.getByLabel(/^Viewing row-a\.png/).waitFor();
    await page.keyboard.press('Escape');
    await page.getByLabel(/^Viewing/).waitFor({ state: 'hidden' });
    // a long press on a picture opens the message's actions: reactions and reply, even for a picture-only post
    await page.getByRole('button', { name: 'Open row-b.png' }).click({ delay: 700 });
    await page.getByRole('toolbar').first().waitFor();
    assert.equal(await page.getByLabel(/^Viewing/).count(), 0, 'a long press does not open the viewer');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Files' }).click();
    await page.getByText('sync-trace.log').waitFor();
    // a touch on a file that is here opens it
    await page.getByRole('button', { name: /^share-row\.png, on this device$/ }).click();
    await page.getByLabel(/^Viewing share-row\.png/).waitFor();
    await page.keyboard.press('Escape');
    // a document too: Markdown is drawn, nothing is copied as a link
    await page.getByRole('button', { name: /^app-spaces-standard\.md, on this device$/ }).click();
    await page.getByLabel('Reading app-spaces-standard.md').waitFor();
    await page.getByRole('heading', { name: 'App spaces: the standard' }).waitFor();
    assert.equal(await page.getByText('Link copied').count(), 0, 'a touch on a file does not copy a link');
    await page.keyboard.press('Escape');
    await page.getByLabel('Reading app-spaces-standard.md').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('attachments on a phone: the tiles are in the thread, a tap opens the viewer, Back closes it', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page, 'Redesign the share row');
    const tile = page.getByRole('button', { name: 'Open share-row.png' });
    await tile.scrollIntoViewIfNeeded();
    await tile.tap();
    await page.getByLabel(/^Viewing share-row\.png/).waitFor();
    await page.getByRole('button', { name: 'Back' }).last().tap(); // the player's, not the pane's
    await page.getByLabel(/^Viewing/).waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('members: the owner removes somebody from every project and adds them back at once; who is no longer here stays listed with the undo; a row is deleted from the list and shown again (2026-12-02)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('Why does sync stall on Zorin?').first().click();
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.locator('[data-project-settings]').waitFor({ timeout: 4000 });
    // who was removed before is there, with the undo; who left has none; nobody is offered a wait
    const amir = page.getByTestId('gone-amir');
    assert.match(await amir.innerText(), /You removed them, 2 days ago\./);
    assert.equal(await amir.getByRole('button', { name: 'Add amir back' }).count(), 1);
    assert.equal(await page.getByTestId('gone-sam').getByRole('button', { name: /back/ }).count(), 0, 'somebody who left is invited again, not added back');
    assert.equal(await page.getByTestId('gone-old-laptop-bot').count(), 0, 'a row deleted from the list is not shown');

    // remove: the dialog asks where
    await page.getByRole('button', { name: 'More about jeffrey' }).click();
    await page.getByRole('menuitem', { name: 'Remove…' }).click();
    await page.getByText('Remove jeffrey?').waitFor();
    await page.getByText(/only you add them\s+back\. You can do that at any moment\./).waitFor();
    await page.getByText('Every project of mine').click();
    await page.getByText(/no invitation of\s+yours lets them in until you add them back/).waitFor();
    await page.getByTestId('remove-member-confirm').click();
    const jeffrey = page.getByTestId('gone-jeffrey');
    await jeffrey.getByText('You removed them from every project, today.').waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('member-jeffrey').count(), 0, 'no longer among the members');
    await page.getByText('jeffrey removed from every project').waitFor();

    // back at once: here only, or everywhere
    await page.getByRole('button', { name: 'Add jeffrey back' }).click();
    await page.getByText('Add jeffrey back?').waitFor();
    await page.getByRole('button', { name: 'Every project' }).click();
    await page.getByTestId('member-jeffrey').waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('gone-jeffrey').count(), 0);
    await page.getByText(/runs an older rKeyChat and will not see this until it\s+updates/).waitFor();

    // delete from the list: this device only, and it can be shown again
    await page.getByRole('button', { name: 'Delete sam from this list' }).click();
    await page.getByTestId('gone-sam').waitFor({ state: 'hidden', timeout: 4000 });
    await page.getByText('2 deleted from this list. Show').waitFor();
    await page.getByTestId('members-hidden-toggle').click();
    await page.getByRole('button', { name: 'Show sam in the list again' }).click();
    await page.getByText('1 deleted from this list. Show').waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
    await page.getByRole('button', { name: 'Delete sam from this list' }).waitFor({ timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('members: somebody removed from every project is listed in Settings, and is added back from there', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('Why does sync stall on Zorin?').first().click();
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.locator('[data-project-settings]').waitFor({ timeout: 4000 });
    await page.getByRole('button', { name: 'More about jeffrey' }).click();
    await page.getByRole('menuitem', { name: 'Remove…' }).click();
    await page.getByText('Every project of mine').click();
    await page.getByTestId('remove-member-confirm').click();
    await page.getByTestId('gone-jeffrey').waitFor({ timeout: 4000 });
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByText('Removed from every project').first().waitFor({ timeout: 4000 });
    await page.getByText(/Removed today\. Out of PearDrive/).waitFor();
    await page.getByRole('button', { name: /Add jeffrey back/ }).click();
    await page.getByText('Removed from every project').first().waitFor({ state: 'hidden', timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// New project in steps (Guy, 2026-12-07): organization, name (with the organization's projects under the field), home
// base, peers, then a review with Create in the bottom-right corner.
async function startNewProject(page, phone) {
  if (phone) {
    await page.getByRole('tab', { name: 'Chats' }).tap();
    await page.getByLabel('New', { exact: true }).first().tap();
    await page.getByRole('menuitem', { name: 'New project' }).tap();
  } else await page.getByText('Create new', { exact: true }).first().click();
  const sheet = page.getByTestId('new-project');
  await sheet.getByTestId('step-org').waitFor();
  return sheet;
}

test('new project on the phone: one step open at a time, the field and its tick above the keyboard, made at once with its agent on a computer (2026-12-07, 2026-12-13)', async () => {
  const { page, ctx, errors } = await open();
  try {
    const sheet = await startNewProject(page, true);
    // step 1 is open, the later ones are only their titles
    assert.equal(await sheet.getByTestId('step-name').count(), 0, 'the name step waits');
    await sheet.getByRole('tab', { name: 'Anjou' }).tap();
    // step 2: the field first, the organization's projects under it; step 1 shrank to its answer
    await sheet.getByTestId('step-name').waitFor();
    assert.ok(await sheet.getByTestId('step-org-line').getByText('Anjou').isVisible(), 'the organization chosen, on one line');
    assert.ok(await sheet.getByTestId('org-context').getByText('PearDrive').isVisible(), "Anjou's projects are shown under the field");
    // the keyboard comes up: the field and the tick stay above it
    await page.setViewportSize({ width: PHONE.width, height: PHONE.height - KEYBOARD });
    await page.waitForTimeout(250);
    const field = await box(sheet.getByTestId('new-project-name'));
    const tick = await box(sheet.getByTestId('step-name-done'));
    assert.ok(field.y >= 0 && field.y + field.height <= PHONE.height - KEYBOARD, 'the name field is above the keyboard');
    assert.ok(tick.y + tick.height <= PHONE.height - KEYBOARD + 1, 'its tick is above the keyboard');
    await page.setViewportSize(PHONE);
    await sheet.getByTestId('new-project-name').fill('Episode Notes');
    await page.keyboard.press('Enter');
    // step 3: the phone cannot hold a folder, so the home base is a computer, with the peer list's dot
    await sheet.getByTestId('home-base').getByText('macbook').waitFor();
    await sheet.getByTestId('step-home-done').tap();
    await sheet.getByTestId('agent-home').waitFor();
    await sheet.getByTestId('step-peers-done').tap();
    // the review: every answer on its line, Create bottom right
    for (const t of ['Anjou', 'Episode Notes', 'macbook']) assert.ok(await sheet.getByText(t, { exact: true }).first().isVisible(), `the review shows ${t}`);
    // the agent the project starts with, and where it runs, shown before Create (2026-12-12)
    assert.equal(await sheet.getByTestId('new-project-agent-line').innerText(), 'Claude · macbook');
    const create = await box(sheet.getByTestId('new-project-create'));
    const card = await box(sheet);
    assert.ok(create.x + create.width > card.x + card.width - 40, 'Create sits at the right');
    await sheet.getByTestId('new-project-create').tap();
    // made here at once (2026-12-13: nobody waits on the macbook); its agent there joins
    await page.getByText('Project ready.').waitFor({ timeout: 6000 });
    await page.getByText('The agent on macbook joins in a moment.').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('new project: an agent on an offline device stops nothing: made at once, its agent joins when that device is on (2026-12-07, 2026-12-13)', async () => {
  const { page, ctx, errors } = await open();
  try {
    const sheet = await startNewProject(page, true);
    await sheet.getByRole('tab', { name: 'None' }).tap();
    await sheet.getByTestId('new-project-name').fill('Read 953');
    await sheet.getByTestId('step-name-done').tap();
    // flip to zorin, which is offline: greyed, with the grey dot, and the word under its name
    await sheet.getByLabel('Next device').tap();
    await sheet.getByTestId('home-base').getByText('zorin').waitFor();
    assert.ok(await sheet.getByTestId('home-base').getByText('Offline').isVisible());
    await sheet.getByTestId('step-home-done').tap();
    await sheet.getByTestId('step-peers-done').tap();
    await sheet.getByTestId('new-project-create').tap();
    await page.getByText('Project ready.').waitFor({ timeout: 6000 });
    await page.getByText('The agent on zorin joins when zorin is online.').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('new project on the desktop: a name already in the organization is caught; made here with PPQ and a person (2026-12-07)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    const sheet = await startNewProject(page, false);
    await sheet.getByRole('tab', { name: 'Anjou' }).click();
    await sheet.getByTestId('new-project-name').fill('peardrive ');
    await sheet.getByText('Already a project in Anjou').waitFor();
    assert.equal(await sheet.getByTestId('step-name-done').getAttribute('aria-disabled'), 'true', 'the tick waits for a free name');
    await sheet.getByTestId('new-project-name').fill('Episode Notes');
    await sheet.getByTestId('step-name-done').click();
    // this computer holds Anjou's projects: it is the home base, ringed as this device
    await sheet.getByTestId('home-base').getByText('This device').waitFor();
    await sheet.getByTestId('step-home-done').click();
    await sheet.getByTestId('agent-p:ppq').click();
    assert.equal(await sheet.getByTestId('agent-p:ppq').getAttribute('aria-checked'), 'true');
    assert.equal(await sheet.getByTestId('agent-claude').getAttribute('aria-checked'), 'false', 'one agent per conversation');
    await sheet.getByTestId('person-jeffrey').click();
    await sheet.getByTestId('step-peers-done').click();
    // the project's agent is shown by name, with where it runs, before the people (2026-12-12)
    assert.match(await sheet.getByTestId('new-project-agent-line').innerText(), /^PPQ · any device, jeffrey$/);
    await sheet.getByTestId('new-project-create').click();
    await page.getByText('Project ready.').waitFor({ timeout: 6000 });
    assert.equal(await page.getByText(/Could not add/).count(), 0, 'the agent and the person were both applied');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('join with key: Home has Create new and Join with key; a pasted invitation knocks and waits on Home until Stop asking (2026-12-04)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByTestId('start-new').first().waitFor({ timeout: 4000 });
    const tiles = await Promise.all(['start-new', 'start-join'].map((id) => box(page.getByTestId(id).first())));
    assert.ok(tiles[0].x < tiles[1].x && Math.abs(tiles[0].y - tiles[1].y) < 2, 'Create new on the left, Join with key on the right, side by side');
    await page.getByTestId('start-join').first().click();
    await page.getByText('Paste the invitation someone sent you', { exact: false }).waitFor();
    await page.getByLabel('Invitation').fill('not a link');
    await page.getByTestId('join-submit').click();
    await page.getByText('Paste the whole invitation: it starts with pearcore://').waitFor();
    await page.getByLabel('Invitation').fill('pearcore://3mJr7AoUXx2WqdKKKK');
    await page.getByTestId('join-submit').click();
    const waiting = page.getByTestId('knock-waiting').first();
    await waiting.waitFor({ timeout: 4000 });
    assert.match(await waiting.innerText(), /Anjou › Memo by Anjou › General/);
    assert.match(await waiting.innerText(), /Waiting for jeffrey to let you in/);
    // Activity is part of Home since 2026-12-07: the knock waits there, and Stop asking takes it off
    await page.getByTestId('knock-stop').first().click();
    await page.getByTestId('knock-waiting').first().waitFor({ state: 'detached', timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('a knock at a project: the card sits in its settings above Invite and in the conversation it was made from; Let in, with the agents answers both (2026-12-04)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('Why does sync stall on Zorin?').first().click();
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.locator('[data-project-settings]').waitFor({ timeout: 4000 });
    // a device used an invitation made from this conversation (the mock knocks as the daemon pushes it)
    assert.equal(await page.evaluate(() => { if (!globalThis.__mockKnock) return 'no hook'; globalThis.__mockKnock('none', 'b2c3d4e5f6071829'); return 'ok'; }), 'ok');
    const card = page.getByTestId('knock-card').first();
    await card.waitFor({ timeout: 4000 });
    assert.match(await card.innerText(), /jeff is knocking/);
    const [c, inv] = await Promise.all([box(card), box(page.getByTestId('project-invite').first())]);
    assert.ok(c.y < inv.y, 'the knock sits just above the invite button');
    // and in the conversation it was made from
    await page.getByRole('tab', { name: 'Chat' }).first().click();
    await page.getByTestId('knock-card').first().waitFor({ timeout: 4000 });
    await page.getByTestId('knock-let-in-agents').first().click();
    await page.getByText('jeff is in').first().waitFor({ timeout: 4000 });
    await page.getByTestId('knock-card').first().waitFor({ state: 'detached', timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('invite: the invitation opens as its QR code and link (PearKit ShareLinkCard); closed, "QR code" brings it back (2026-12-07)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('Why does sync stall on Zorin?').first().click();
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.getByTestId('project-invite').first().click();
    const qr = page.getByTestId('invitation-qr');
    await qr.waitFor({ timeout: 4000 });
    await qr.getByLabel('QR code for Invitation').waitFor();
    assert.match(await qr.innerText(), /pearcore:\/\//);
    assert.match(await qr.innerText(), /Copy Link/);
    await page.waitForTimeout(500); // the dialog fades in
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-invite-qr-desktop.png') });
    await page.keyboard.press('Escape');
    await qr.waitFor({ state: 'detached', timeout: 4000 });
    await page.getByTestId('invitation-show-qr').first().click();
    await page.getByTestId('invitation-qr').waitFor({ timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// a camera that shows one QR code: Chromium's fake camera plays a .y4m file, white with the code in black
function qrVideo(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const W = 640, H = 480, cell = Math.floor(360 / (n + 8));
  const x0 = Math.floor((W - cell * n) / 2), y0 = Math.floor((H - cell * n) / 2);
  const y = Buffer.alloc(W * H, 235);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c))
    for (let dy = 0; dy < cell; dy++) y.fill(16, (y0 + r * cell + dy) * W + x0 + c * cell, (y0 + r * cell + dy) * W + x0 + (c + 1) * cell);
  const uv = Buffer.alloc((W / 2) * (H / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv]);
  const file = path.join(os.tmpdir(), `rkc-qr-${process.pid}.y4m`);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
  return file;
}

test('join on the phone: the camera opens, reads the invitation\'s QR code and knocks; "Paste a code instead" gives the field (2026-12-07)', async () => {
  const video = qrVideo('pearcore://3mJr7AoUXx2WqdKKKK');
  const cam = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  const ctx = await cam.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, colorScheme: 'dark', permissions: ['camera'] });
  try {
    await ctx.addInitScript(() => { window.rkcMobile = { copy: () => true, share: () => true }; });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${PORT}/app/`, { waitUntil: 'networkidle' });
    await page.getByTestId('start-join').first().tap();
    await page.getByTestId('join-scanner').waitFor({ timeout: 4000 });
    // first the way out of the camera, then back to it
    await page.getByText('Paste a code instead').tap();
    await page.getByTestId('join-code').waitFor();
    await page.getByTestId('join-scan').tap();
    await page.getByTestId('join-scanner').waitFor();
    await page.waitForTimeout(700); // the dialog fades in, the camera starts
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-join-scan-phone.png') });
    // the code is read and this device knocks, with nothing pressed
    await page.getByTestId('knock-waiting').first().waitFor({ timeout: 8000 });
    assert.match(await page.getByTestId('knock-waiting').first().innerText(), /Waiting for jeffrey to let you in/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
    await cam.close();
    fs.rmSync(video, { force: true });
  }
});

test('invite on the phone: the QR code on top, big enough to scan from another phone, the link and Share under it (2026-12-07)', async () => {
  const { page, ctx, errors } = await open();
  try {
    await page.evaluate(() => { window.rkcMobile = { copy: () => true, share: () => true }; });
    await openThread(page);
    await page.getByRole('tab', { name: 'Project settings' }).tap();
    await page.locator('[data-project-settings]').waitFor({ timeout: 4000 });
    await page.getByTestId('project-invite').first().tap();
    const qr = page.getByTestId('invitation-qr');
    await qr.waitFor({ timeout: 4000 });
    await page.waitForTimeout(500);
    const [code, copy] = await Promise.all([box(qr.getByLabel('QR code for Invitation')), box(qr.getByText('Copy Link'))]);
    assert.ok(code.width >= 180, 'the code is at least 180 px across');
    assert.ok(code.y + code.height <= copy.y, 'the code sits above the link and its buttons');
    await qr.getByText('Share').waitFor();
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-invite-qr-phone.png') });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('dock on the phone: Home, Projects, Settings and the account; Home holds the notifications, with their count on its tab (2026-12-07)', async () => {
  const { page, ctx, errors } = await open();
  try {
    const tabs = await page.getByRole('tab').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') || e.textContent?.trim()));
    for (const t of ['Home', 'Chats', 'Peers', 'Account']) assert.ok(tabs.some((x) => x?.startsWith(t)), `a ${t} tab (${tabs.join(', ')})`);
    assert.ok(!tabs.some((x) => x?.startsWith('Settings')), 'no Settings tab on the phone: the settings are under Account (2026-12-08)');
    assert.ok(!tabs.some((x) => x?.startsWith('Activity')), 'no Activity tab');
    const notes = page.getByTestId('home-notifications');
    await notes.waitFor({ timeout: 4000 });
    assert.ok((await notes.innerText()).trim().length > 0, 'the notifications are on Home');
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-home-phone.png'), fullPage: false });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('account on the phone: the picture and the devices; Add a device takes the NEW device\'s code, shows its name and key, and signs it in on a yes (2026-12-09)', async () => {
  const { page, ctx, errors } = await open();
  try {
    await page.getByRole('tab', { name: 'Account' }).tap();
    await page.getByTestId('account-page').waitFor({ timeout: 4000 });
    assert.equal((await page.getByTestId('account-name').innerText()).trim(), 'guy');
    const devices = await page.getByTestId('account-devices').innerText();
    assert.match(devices, /This device/);
    assert.match(devices, /macbook[\s\S]*Online/);
    assert.match(devices, /zorin[\s\S]*Offline/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-account-phone.png') });
    // no link is made here any more: this device asks for the new device's code (a camera first, on a phone)
    await page.getByTestId('account-add-device').tap();
    await page.getByTestId('add-device-scanner').waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('account-device-qr').count(), 0, 'the account\'s device shows no code of its own');
    await page.getByText('Paste the code instead').tap();
    await page.getByTestId('add-device-code').fill('not a code');
    await page.getByTestId('add-device-submit').tap();
    assert.match(await page.getByTestId('add-device-error').innerText(), /starts with pearcore:\/\//);
    await page.getByTestId('add-device-code').fill('pearcore://3mJr7AoUXx2WqdKKKK');
    await page.getByTestId('add-device-submit').tap();
    // the new device heard it and asks ITS person first: this device shows what the new one is showing, to compare
    const waiting = page.getByTestId('add-device-waiting');
    await waiting.waitFor({ timeout: 4000 });
    assert.equal(await waiting.getAttribute('data-seen'), 'yes');
    await page.getByText('Say yes on the new device first').first().waitFor();
    assert.match(await page.getByTestId('add-device-self-account').innerText(), /@guy[\s\S]*account key 9c41d07be25a…/);
    assert.match(await page.getByTestId('add-device-self-device').innerText(), /studio[\s\S]*key 5be2c7a1904f…/);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-add-device-seen-phone.png') });
    // after the yes there, the new device's request comes: who it is, to compare with its screen, before anything is given
    const ask = page.getByTestId('add-device-ask');
    await ask.waitFor({ timeout: 4000 });
    assert.match(await page.getByText('Sign "thinkpad" in to your account?').first().innerText(), /thinkpad/);
    assert.match(await page.getByTestId('add-device-who').innerText(), /thinkpad[\s\S]*key 4665a6ec194a…/);
    assert.match(await ask.innerText(), /Signs in with: guy \(human\)/);
    assert.ok(!/thinkpad/.test(await page.getByTestId('account-devices').innerText()), 'nothing is given before the yes');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-add-device-ask-phone.png') });
    await page.getByTestId('add-device-yes').tap();
    await page.getByText('"thinkpad" is signed in').waitFor({ timeout: 4000 });
    // the list is read again from the daemon after the yes: wait for the row itself, not for the toast that names it
    await page.getByTestId('account-devices').getByText('thinkpad').first().waitFor({ timeout: 4000 });
    assert.match(await page.getByTestId('account-devices').innerText(), /thinkpad[\s\S]*Online/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('add a device on the phone: the camera reads the code the new device shows, and its request comes back with nothing typed (2026-12-09)', async () => {
  const video = qrVideo('pearcore://3mJr7AoUXx2WqdKKKK');
  const cam = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
  const ctx = await cam.newContext({ viewport: PHONE, isMobile: true, hasTouch: true, colorScheme: 'dark', permissions: ['camera'] });
  try {
    await ctx.addInitScript(() => { window.rkcMobile = { copy: () => true, share: () => true }; });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${PORT}/app/`, { waitUntil: 'networkidle' });
    await page.getByRole('tab', { name: 'Account' }).tap();
    await page.getByTestId('account-add-device').tap();
    await page.getByTestId('add-device-scanner').waitFor({ timeout: 4000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-add-device-scan-phone.png') });
    await page.getByTestId('add-device-ask').waitFor({ timeout: 8000 });
    assert.match(await page.getByTestId('add-device-who').innerText(), /thinkpad/);
    // a no gives nothing
    await page.getByTestId('add-device-no').tap();
    await page.getByText('"thinkpad" was not signed in').waitFor({ timeout: 4000 });
    assert.ok(!/thinkpad/.test(await page.getByTestId('account-devices').innerText()));
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
    await cam.close();
    fs.rmSync(video, { force: true });
  }
});

test('sign this device in, on the phone: it shows its own code and key, says who answered, and ends signed in; nothing is pasted (2026-12-09)', async () => {
  const { page, ctx, errors } = await open();
  try {
    await page.evaluate(() => { window.rkcMobile = { copy: () => true, share: () => true }; });
    await page.getByRole('tab', { name: 'Account' }).tap();
    await page.getByTestId('account-sign-in').tap();
    const qr = page.getByTestId('device-code-qr');
    await qr.waitFor({ timeout: 4000 });
    await qr.getByLabel("QR code for This device's code").waitFor();
    assert.match(await qr.innerText(), /pearcore:\/\//);
    const code = await box(qr.getByLabel("QR code for This device's code"));
    assert.ok(code.width >= 180, 'the code is at least 180 px across');
    assert.match(await page.getByTestId('device-code-self').innerText(), /studio[\s\S]*key [0-9a-f]{12}…/);
    assert.match(await page.getByTestId('device-code-line').innerText(), /Waiting for a device of your account to scan it/);
    assert.equal(await page.getByTestId('device-code').locator('input:not([readonly]), textarea:not([readonly])').count(), 0, 'no field to type or paste into on the new device');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-phone.png') });
    // a device of the account scanned it (the mock answers after three seconds): THIS device's person is asked first
    const who = page.getByTestId('device-code-who');
    await who.waitFor({ timeout: 6000 });
    await page.getByText('Is this your account?').first().waitFor();
    assert.equal(await qr.count(), 0, 'the code is used: it is no longer shown');
    assert.match(await page.getByTestId('device-code-account').innerText(), /@guy[\s\S]*account key 9c41d07be25a…/);
    assert.match(await page.getByTestId('device-code-by').innerText(), /macbook[\s\S]*key 71f3a8c02d6e…/);
    assert.match(await page.getByTestId('device-code-line').innerText(), /macbook answered for @guy\. Nothing is signed yet/);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-confirm-phone.png') });
    // and nothing goes on by itself: it waits for the yes here
    await page.waitForTimeout(4500);
    assert.equal(await page.getByTestId('device-code').getAttribute('data-status'), 'confirm');
    await page.getByTestId('device-code-yes').tap();
    await page.getByText(/You said yes here\. Now say yes on macbook/).waitFor({ timeout: 4000 });
    assert.match(await page.getByTestId('device-code-self').innerText(), /studio/, 'now this device shows its own name and key, for the other screen');
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-asked-phone.png') });
    // and the other device's person said yes
    await page.getByText(/Signed in to @guy: \d+ projects?/).waitFor({ timeout: 8000 });
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-joined-phone.png') });
    await page.getByTestId('device-code-done').tap();
    await page.getByTestId('device-code').waitFor({ state: 'detached', timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the answer came while the code waited in the background: the question opens by itself, and a no signs nothing (2026-12-09)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('guy', { exact: true }).last().click();
    await page.getByTestId('account-page').waitFor({ timeout: 4000 });
    await page.getByTestId('account-sign-in').click();
    await page.getByTestId('device-code-qr').waitFor({ timeout: 4000 });
    await page.getByText('Keep waiting in the background').click();
    await page.getByTestId('device-code').waitFor({ state: 'detached', timeout: 4000 });
    // a device answers: nobody opened anything, and the person is asked
    const who = page.getByTestId('device-code-who');
    await who.waitFor({ timeout: 6000 });
    assert.equal(await page.getByTestId('device-code-who').count(), 1, 'asked once, not by two dialogs');
    assert.match(await who.innerText(), /@guy[\s\S]*account key 9c41d07be25a…[\s\S]*macbook[\s\S]*key 71f3a8c02d6e…/);
    assert.match(await page.getByTestId('device-code-yes').innerText(), /Yes, sign in to @guy/);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-confirm-desktop.png') });
    await page.getByTestId('device-code-no').click();
    await page.getByText(/Not signed in: you said no to macbook\./).waitFor({ timeout: 4000 });
    await page.getByTestId('device-code-again').waitFor();
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-refused-desktop.png') });
    await page.waitForTimeout(4500);
    assert.equal(await page.getByText(/Signed in to @guy/).count(), 0, 'a no is the end of that code');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('devices on the desktop: Add a device by pasting the new device\'s code; a device that is already somebody else says why; this device can show its own code and take it away (2026-12-09)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('guy', { exact: true }).last().click();
    await page.getByTestId('account-page').waitFor({ timeout: 4000 });
    await page.getByTestId('account-add-device').click();
    // on a computer the field comes first
    await page.getByTestId('add-device-code').waitFor({ timeout: 4000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-add-device-desktop.png') });
    await page.getByTestId('add-device-code').fill('pearcore://bob3mJr7AoUXx2WqdKKKK');
    await page.getByTestId('add-device-submit').click();
    assert.match(await page.getByTestId('add-device-error').innerText(), /already @bob/);
    // a new device that takes its time: this one waits, and the request shows when it comes
    await page.getByTestId('add-device-code').fill('pearcore://slow3mJr7AoUXx2WqdKKKK');
    await page.getByTestId('add-device-submit').click();
    await page.getByTestId('add-device-waiting').waitFor({ timeout: 4000 });
    await page.getByTestId('add-device-ask').waitFor({ timeout: 6000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-add-device-ask-desktop.png') });
    await page.getByTestId('add-device-yes').click();
    await page.getByText('"thinkpad" is signed in').waitFor({ timeout: 4000 });
    await page.getByTestId('account-devices').getByText('thinkpad').first().waitFor({ timeout: 4000 });
    assert.match(await page.getByTestId('account-devices').innerText(), /thinkpad/);
    // this device's own code, and taking it away
    await page.getByTestId('account-sign-in').click();
    await page.getByTestId('device-code-qr').waitFor({ timeout: 4000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-device-code-desktop.png') });
    await page.getByTestId('device-code-cancel').click();
    await page.getByTestId('device-code').waitFor({ state: 'detached', timeout: 4000 });
    await page.waitForTimeout(3500);
    assert.equal(await page.getByText(/macbook answered/).count(), 0, 'a code taken away is answered by nobody');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('account on the desktop: under Settings at the bottom left, opens in the middle; Sync brings every device into every project (2026-12-07)', async () => {
  const { page, ctx, errors } = await open({ phone: false });
  try {
    await page.getByText('guy', { exact: true }).last().click();
    await page.getByTestId('account-page').waitFor({ timeout: 4000 });
    await page.getByTestId('account-sync').click();
    await page.getByText(/Every device is in all \d+ projects/).waitFor({ timeout: 4000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(os.tmpdir(), 'rkc-account-desktop.png') });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('files into a conversation: the paperclip on the right of the field opens the add window; two files go as one message (2026-12-08)', async () => {
  const { page, ctx, errors } = await open();
  try {
    await openThread(page);
    const clip = page.getByTestId('composer-attach');
    await clip.waitFor({ timeout: 4000 });
    const [field, pin] = [await page.getByRole('textbox').last().boundingBox(), await clip.boundingBox()];
    assert.ok(pin.x > field.x, 'the paperclip is to the right of the field');
    await clip.tap();
    await page.getByTestId('add-files').waitFor({ timeout: 4000 });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rkc-files-'));
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'two');
    await page.setInputFiles('[data-testid="add-files-input"]', [path.join(dir, 'a.txt'), path.join(dir, 'b.txt')]);
    assert.equal(await page.getByTestId('add-files-done').innerText(), 'Add 2 files');
    await page.getByTestId('add-files-done').tap();
    await page.getByText('Added 2 files').first().waitFor({ timeout: 6000 });
    assert.ok(await page.getByText('a.txt').first().isVisible(), 'the files show in the message');
    await page.getByTestId('add-files').waitFor({ state: 'detached', timeout: 4000 }); // the window closed
    fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ---------- leaving an account, from both sides (2026-12-10; docs/how-a-device-signs-in.md, "Leaving an account") ----------

const toAccount = async (page, phone) => {
  if (phone) await page.getByRole('tab', { name: 'Account' }).first().tap();
  else await page.getByText('guy', { exact: true }).last().click();
  await page.getByTestId('account-page').waitFor({ timeout: 4000 });
};

for (const phone of [true, false]) {
  const on = phone ? 'phone' : 'desktop';

  test(`leaving, ${on}: the device that holds the account key removes a device; it stays listed with the way back beside it`, async () => {
    const { page, ctx, errors } = await open({ phone });
    try {
      await toAccount(page, phone);
      await rowMenu(page, 'zorin', 'Remove from the account…');
      await page.getByTestId('remove-device-confirm').waitFor({ timeout: 4000 });
      const dialog = await page.getByRole('dialog').innerText();
      assert.match(dialog, /sign it in again at any time, with no wait/);
      // the lockdown (2026-12-10): everything that runs on the device goes with it, and keeping its agents is a choice, off
      assert.match(dialog, /Everything from that device stops at once[\s\S]*its agents \(claude-zorin and kimi-zorin\) included/);
      assert.match(await page.getByTestId('remove-device-agents').innerText(), /Keep its agents[\s\S]*Off: claude-zorin and kimi-zorin are locked out with the device/);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(os.tmpdir(), `rkc-remove-device-${on}.png`) });
      await page.getByTestId('remove-device-confirm').click();
      await page.getByText('zorin is out of your account').waitFor({ timeout: 4000 });
      assert.doesNotMatch(await page.getByTestId('account-devices').innerText(), /zorin/, 'no longer among the devices');
      assert.match(await page.getByTestId('account-devices-left').innerText(), /zorin[\s\S]*You removed it/);
      await page.getByTestId('account-back-zorin').waitFor({ timeout: 2000 });
      // its agents are listed under it, locked out, with the way back in beside them: one press, and one press back
      assert.match(await page.getByTestId('account-agents-zorin').innerText(), /claude-zorin and kimi-zorin[\s\S]*locked out with it/);
      await page.getByTestId('account-keep-agents-zorin').click();
      await page.getByTestId('account-lock-agents-zorin').waitFor({ timeout: 4000 });
      assert.match(await page.getByTestId('account-agents-zorin').innerText(), /kept: still in their projects, and zorin receives those/);
      assert.doesNotMatch(await page.getByTestId('account-devices').innerText(), /zorin/, 'keeping the agents does not sign the device in');
      await page.getByTestId('account-lock-agents-zorin').click();
      await page.getByTestId('account-keep-agents-zorin').waitFor({ timeout: 4000 });
      // a device that signed out asking to keep its agent: locked out all the same, and the ask is said beside it
      assert.match(await page.getByTestId('account-agents-mac-mini').innerText(), /hermes-mini[\s\S]*locked out with it[\s\S]*mac-mini asked to keep it/);
      assert.equal(await page.getByTestId('account-sign-out').count(), 0, 'the device that holds the key has no "Sign out"');
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });

  test(`leaving, ${on}: a signed-in device signs out; its page then says so, with one button to sign in again`, async () => {
    const { page, ctx, errors } = await open({ phone, query: '?signin=member' });
    try {
      await toAccount(page, phone);
      assert.equal(await page.getByRole('button', { name: 'More for zorin' }).count(), 0, 'a device that does not hold the key removes nobody');
      const out = page.getByTestId('account-sign-out');
      await out.scrollIntoViewIfNeeded();
      await out.click();
      await page.getByTestId('sign-out-confirm').waitFor({ timeout: 4000 });
      assert.match(await page.getByRole('dialog').innerText(), /This device only, and everything that runs on it[\s\S]*the folders on it stay[\s\S]*Nothing waits/);
      // the agent that runs here goes with the device; the device can ask to keep it, and does not decide it
      const mine = page.getByTestId('sign-out-agents');
      assert.match(await mine.innerText(), /Ask to keep the agent that runs here[\s\S]*rkeychat is locked out with this device/);
      assert.match(await mine.innerText(), /Off: it stays out/, 'asking is off until the person says so');
      await mine.getByRole('switch').click();
      assert.match(await mine.innerText(), /stays locked out until the yes there/);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(os.tmpdir(), `rkc-sign-out-${on}.png`) });
      await page.getByTestId('sign-out-confirm').click();
      await page.getByText('Signed out of @guy').first().waitFor({ timeout: 4000 });
      await page.getByText(/The account is asked to keep rkeychat/).first().waitFor({ timeout: 2000 });
      await page.getByTestId('account-out').waitFor({ timeout: 4000 });
      assert.match(await page.getByTestId('account-out').innerText(), /Sign this device in again[\s\S]*Signed out today/);
      assert.match(await page.getByTestId('account-out-agents-locked').innerText(), /rkeychat: locked out with this device[\s\S]*Keep the agents/);
      assert.equal(await page.getByTestId('account-sign-out').count(), 0);
      assert.equal(await page.getByTestId('account-sign-in').count(), 0, 'the button to sign in is drawn once, at the top');
      // the way back: the same code as a first sign-in
      await page.getByTestId('account-sign-in-again').scrollIntoViewIfNeeded();
      await page.getByTestId('account-sign-in-again').click();
      await page.getByTestId('device-code-qr').waitFor({ timeout: 4000 });
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });

  test(`leaving, ${on}: a device that was removed says who took it out and when, and how it comes back`, async () => {
    const { page, ctx, errors } = await open({ phone, query: '?signin=removed' });
    try {
      await toAccount(page, phone);
      const out = await page.getByTestId('account-out').innerText();
      assert.match(out, /Taken out yesterday by the device that holds the account key/);
      assert.match(out, /Every project comes back, with no wait/);
      assert.match(await page.getByTestId('account-out-agents-locked').innerText(), /rkeychat: locked out with this device/);
      assert.equal(await page.getByTestId('account-out-agents-kept').count(), 0);
      await page.screenshot({ path: path.join(os.tmpdir(), `rkc-removed-device-${on}.png`) });
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });

  test(`leaving, ${on}: a removed device whose agents the account kept says so, and that it still receives their projects`, async () => {
    const { page, ctx, errors } = await open({ phone, query: '?signin=kept' });
    try {
      await toAccount(page, phone);
      assert.match(await page.getByTestId('account-out-agents-kept').innerText(), /rkeychat: kept by the account[\s\S]*Still in one project of @guy[\s\S]*You are not in it from here/);
      assert.equal(await page.getByTestId('account-out-agents-locked').count(), 0);
      await page.screenshot({ path: path.join(os.tmpdir(), `rkc-removed-device-kept-${on}.png`) });
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });

  test(`leaving, ${on}: the owner's word at the removal keeps the agents of the device in their projects`, async () => {
    const { page, ctx, errors } = await open({ phone });
    try {
      await toAccount(page, phone);
      await rowMenu(page, 'zorin', 'Remove from the account…');
      const sw = page.getByTestId('remove-device-agents').getByRole('switch');
      await sw.waitFor({ timeout: 4000 });
      await sw.click();
      assert.match(await page.getByTestId('remove-device-agents').innerText(), /claude-zorin and kimi-zorin stay in their projects, and zorin keeps receiving those projects/);
      await page.getByTestId('remove-device-confirm').click();
      await page.getByText(/claude-zorin and kimi-zorin stay in rKeyChat Lab, as you said/).first().waitFor({ timeout: 4000 });
      await page.getByTestId('account-lock-agents-zorin').waitFor({ timeout: 4000 });
      assert.equal(await page.getByTestId('account-keep-agents-zorin').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });

  test(`leaving, ${on}: at the yes to a device, its agents are not put into every project unless the switch says so`, async () => {
    const { page, ctx, errors } = await open({ phone, query: '?signin=agents' });
    try {
      await toAccount(page, phone);
      await page.getByTestId('account-answer-ask').last().click();
      const sw = page.getByTestId('approval-agents');
      await sw.waitFor({ timeout: 4000 });
      assert.match(await page.getByRole('dialog').innerText(), /Also put its agents into every project[\s\S]*Off: the device and its person are signed in/);
      // a sign-in again: who was locked out with the device comes back with it, and the yes is told so beforehand
      const cb = page.getByTestId('approval-comes-back');
      assert.match(await cb.innerText(), /Let hermes-mini back in with it[\s\S]*It was locked out with this device when it left your account\. On: back in the projects it was in, at the yes/);
      await cb.getByRole('switch').click();
      assert.match(await cb.innerText(), /Off: the device and its person are signed in, and it stays out/);
      await cb.getByRole('switch').click();
      await page.waitForTimeout(500); // the dialog fades in: the picture is taken when it is there
      await page.screenshot({ path: path.join(os.tmpdir(), `rkc-sign-in-agents-${on}.png`) });
      assert.deepEqual(errors, []);
    } finally {
      await ctx.close();
    }
  });
}

// ---- the account as a tree, and moving it to a new key (2026-12-11; drawn on the fake daemon's practice scenes) ----
const account = async (page) => {
  await page.getByRole('tab', { name: 'Account' }).tap();
  await page.getByTestId('account-tree').waitFor({ timeout: 4000 });
};

test('the account is a tree: the device that holds the account key at the top, the others under it', async () => {
  const { page, ctx, errors } = await open();
  try {
    await account(page);
    assert.match(await page.getByTestId('account-tree').innerText(), /^\s*ACCOUNT KEY\s+studio/i, 'this device holds the key and is at the top');
    assert.match(await page.getByTestId('tree-root').innerText(), /studio[\s\S]*adds and removes everything below/);
    assert.match(await page.getByTestId('tree-device-macbook').innerText(), /signed in by the account key/);
    assert.equal(await page.getByTestId('account-key-lost').count(), 0, 'the device that holds the key is not offered "the key is lost"');
    assert.equal(await page.getByRole('button', { name: 'More for the account key' }).count(), 0, 'nor in the menu of its own row');
    assert.equal(await page.getByRole('button', { name: 'More for zorin' }).count(), 1, 'what it can do with a device is behind that row\'s three dots');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the key is lost: the move asks four things, waits, wants the name typed, and only then moves the account', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=lost' });
  try {
    await account(page);
    assert.match(await page.getByTestId('tree-root').innerText(), /MacBook Pro 6/, 'before: the key is on the MacBook');
    // from the three dots of the key's own row (the Emergency block further down opens the same thing)
    await rowMenu(page, 'the account key', 'This key is lost…');
    await page.getByTestId('move-step-0').waitFor();
    assert.match(await page.getByTestId('dialog-step').innerText(), /step 1 of 4/i);
    assert.ok(await page.getByTestId('move-next').isDisabled(), 'nothing goes on until the words are answered');
    await page.getByText("I don't have them").tap();
    await page.getByTestId('move-next').tap();
    await page.getByTestId('move-step-1').waitFor();
    await page.getByTestId('move-next').tap();
    await page.getByTestId('move-step-2').waitFor();
    assert.match(await page.getByTestId('move-after').innerText(), /Guy phone/, 'after: this device at the top');
    // the numbers are counted, not written: the fake daemon holds 4 projects of this account and 2 of other people
    assert.match(await page.getByTestId('move-carried').innerText(), /4\s+projects you own\s+With \d+ conversations and \d+ files[\s\S]*2\s+projects of other people/);
    await page.getByTestId('move-next').tap();
    await page.getByTestId('move-step-3').waitFor();
    assert.match(await page.getByTestId('move-alarm').innerText(), /Nobody ever needs you to do this/);
    // the yes shows both keys before anything is typed: the old one with its device, the new one with "this device"
    const keys = await page.getByTestId('key-change').innerText();
    assert.match(keys, /OLD ACCOUNT KEY\s+MacBook Pro 6\s+9c41d0…c3e81f/i, 'the old key, start and end, with the device it is on');
    assert.match(keys, /NEW ACCOUNT KEY\s+Guy phone\s+this device\s+e27a05…5c2d08/i, 'the new key, start and end, on this device');
    const yes = page.getByTestId('move-yes');
    assert.ok(await yes.isDisabled(), 'no yes at once');
    const typed = page.getByTestId('move-typed');
    // the field is empty: a grey example in it read as something the phone had filled in
    assert.equal(await typed.getAttribute('placeholder'), null, 'no example text in the field');
    assert.equal(await typed.getAttribute('autocomplete'), 'off');
    await typed.fill('some other name');
    assert.match(await page.getByTestId('move-typed-says').innerText(), /Not that name/);
    await page.waitForTimeout(5600);
    assert.ok(await yes.isDisabled(), 'the wait is over and the wrong name still does not move anything');
    await typed.fill('macbook pro 6');
    assert.match(await page.getByTestId('move-typed-says').innerText(), /That is the one/, 'capitals do not matter');
    await yes.tap();
    await page.getByTestId('move-status').waitFor({ timeout: 6000 });
    assert.match(await page.getByTestId('account-tree').innerText(), /^\s*ACCOUNT KEY · NEW\s+Guy phone/i, 'the phone is the top of the tree');
    assert.match(await page.getByTestId('tree-retired').innerText(), /MacBook Pro 6[\s\S]*old key retired/, 'the old key is shown as retired, not gone');
    assert.match(await page.getByTestId('move-status').innerText(), /OLD ACCOUNT KEY\s+MacBook Pro 6[\s\S]*NEW ACCOUNT KEY\s+Guy phone\s+this device/i);
    assert.match(await page.getByTestId('move-people').innerText(), /@jeffrey\s+waiting for verification/, 'every other person waits to verify the new key');
    // a waiting line is a button: behind it, what to do with that person, in the words their own screen uses
    await page.getByTestId('move-person-jeffrey').tap();
    await page.getByTestId('prove').waitFor({ timeout: 3000 });
    const prove = await page.getByTestId('prove').innerText();
    assert.match(prove, /Prove to @jeffrey that this is you/);
    assert.match(prove, /Read them the six digits above/);
    assert.match(await page.getByTestId('prove-their-side').innerText(), /@guy is changing their account key\s+You need to approve this\. Are you certain this is still guy\?/);
    await page.getByTestId('prove-done').tap();
    await page.getByTestId('prove').waitFor({ state: 'detached', timeout: 3000 });
    // the fake daemon has @jeffrey verify a little later: the same line turns to verified, and says what was checked
    await page.getByText('verified · strong').waitFor({ timeout: 20000 });
    await page.getByTestId('move-person-jeffrey').tap();
    assert.match(await page.getByTestId('prove').innerText(), /@jeffrey approved your new key[\s\S]*What they checked: code, call/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the move is cut off before it reaches every project: the page says how many are left, and "Move it too" takes them', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=cut' });
  try {
    await account(page);
    // this phone has a key of its own (it made a project once): the account key is still the one on the MacBook
    assert.match(await page.getByTestId('tree-root').innerText(), /MacBook Pro 6/);
    await rowMenu(page, 'the account key', 'This key is lost…');
    await page.getByTestId('move-step-0').waitFor();
    await page.getByText("I don't have them").tap();
    for (const step of [1, 2, 3]) {
      await page.getByTestId('move-next').tap();
      await page.getByTestId(`move-step-${step}`).waitFor();
    }
    await page.getByTestId('move-typed').fill('macbook pro 6');
    await page.waitForTimeout(5600);
    await page.getByTestId('move-yes').tap();
    await page.getByTestId('move-left').waitFor({ timeout: 6000 });
    assert.match(await page.getByTestId('move-left').innerText(), /1 project still on the old key[\s\S]*Nothing is lost[\s\S]*Move it too/);
    assert.match(await page.getByTestId('account-tree').innerText(), /^\s*ACCOUNT KEY · NEW\s+Guy phone/i, 'the phone is the top of the tree all the same');
    await page.getByTestId('move-left-go').tap();
    await page.getByTestId('move-left').waitFor({ state: 'detached', timeout: 6000 });
    await page.getByTestId('move-status').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('your other device is asked "was this you?": no yes before the digits are compared, and "not me" keeps the old key', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=sibling' });
  try {
    await page.getByTestId('was-this-you').waitFor({ timeout: 6000 });
    assert.match(await page.getByTestId('key-code').innerText(), /\d\d \d\d \d\d/);
    assert.ok(await page.getByTestId('was-this-you-yes').isDisabled(), 'the yes waits for the comparison');
    await page.getByTestId('was-this-you-no').tap();
    await page.getByTestId('was-this-you').waitFor({ state: 'detached', timeout: 4000 });
    await account(page);
    assert.match(await page.getByTestId('tree-root').innerText(), /MacBook Pro 6/, 'this device stays under the old key');
    assert.match(await page.getByTestId('tree-device-Guy phone').innerText(), /not trusted here/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test("a friend's side: the moved account waits for their approval; only the compared code makes the verification strong", async () => {
  const { page, ctx, errors } = await open({ query: '?scene=friend' });
  try {
    await page.getByTestId('verify-key').waitFor({ timeout: 6000 });
    assert.match(await page.getByRole('dialog', { name: /is changing their account key/ }).innerText(), /@jeffrey is changing their account key\s+You need to approve this\. Are you certain this is still jeffrey\?/);
    assert.match(await page.getByTestId('verify-steps').innerText(), /Reach @jeffrey a way you used before today[\s\S]*read the six digits[\s\S]*Tick what you did/);
    // the three answers do not scroll away with the boxes: they are pinned under the body
    const answers = await box(page.getByTestId('verify-allow'));
    assert.ok(answers.y + answers.height <= PHONE.height, 'the approve button is on screen before any scrolling');
    const meter = page.getByTestId('verify-strength');
    assert.match(await meter.innerText(), /not verified/i);
    // nothing ticked: the first press only warns
    await page.getByTestId('verify-allow').tap();
    await page.getByTestId('verify-sure').waitFor({ timeout: 2000 });
    await page.getByTestId('verify-call').tap();
    await page.getByTestId('verify-person').tap();
    assert.match(await meter.innerText(), /weak/i, 'a call and a meeting prove the person, not the key');
    await page.getByTestId('verify-code').tap();
    assert.match(await meter.innerText(), /strong/i);
    await page.getByTestId('verify-allow').tap();
    await page.getByTestId('verify-key').waitFor({ state: 'detached', timeout: 4000 });
    await account(page);
    assert.match(await page.getByTestId('key-changes').innerText(), /approved the new key[\s\S]*strong \(c/i);
    assert.equal(await page.getByTestId('key-change-undo-jeffrey').count(), 1, 'the yes can be taken back');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ---- every window inside the screen (2026-12-11: "I can't actually see the X and the title"; "the keyboard is
// covering up where I'm typing"). Fixed once, in the Dialog every dialog is; tried here on the longest one. ----
const TOP_ZONE = 62; // an iPhone's status bar and island
const HOME_BAR = 34;
const edgesOf = (page) =>
  page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"]')].pop();
    const at = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
    const body = d?.querySelector('[data-testid="dialog-body"]');
    return { title: at(d?.querySelector('[role="heading"]')), x: at(d?.querySelector('[aria-label="Close"]')), actions: at(d?.querySelector('[data-testid="dialog-actions"]')), body: at(body), more: body ? body.scrollHeight - body.clientHeight : 0 };
  });
const toTheYes = async (page) => {
  await account(page);
  await rowMenu(page, 'the account key', 'This key is lost…');
  await page.getByText("I don't have them").tap();
  for (const n of [1, 2, 3]) {
    await page.getByTestId('move-next').tap();
    await page.getByTestId(`move-step-${n}`).waitFor();
  }
};

test("a dialog taller than the phone keeps its title, its X and its buttons on screen, under the top zone and above the home bar", async () => {
  const { page, ctx, errors } = await open({ query: '?scene=lost' });
  try {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: TOP_ZONE, bottom: HOME_BAR } });
    await account(page);
    await rowMenu(page, 'the account key', 'This key is lost…');
    await page.getByText("I don't have them").tap();
    for (const n of [1, 2]) {
      await page.getByTestId('move-next').tap();
      await page.getByTestId(`move-step-${n}`).waitFor();
    }
    await page.waitForTimeout(400);
    const e = await edgesOf(page);
    assert.ok(e.more > 40, `this step is longer than the screen (${e.more}px more to scroll)`);
    assert.ok(e.title.top >= TOP_ZONE && e.x.top >= TOP_ZONE, `the title (${e.title.top}) and the X (${e.x.top}) are under the top zone`);
    assert.ok(e.actions.bottom <= PHONE.height - HOME_BAR, `the buttons (${e.actions.bottom}) are above the home bar`);
    // the body scrolls between them; the title and the buttons do not move
    await page.getByTestId('dialog-body').last().evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const after = await edgesOf(page);
    assert.equal(after.title.top, e.title.top);
    assert.equal(after.actions.bottom, e.actions.bottom);
    // a new step starts at its top
    await page.getByTestId('move-next').tap();
    await page.getByTestId('move-step-3').waitFor();
    assert.equal(await page.getByTestId('dialog-body').last().evaluate((el) => el.scrollTop), 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the field being typed in stays above the keyboard, with the title and the buttons still on screen (a phone covers the page, it does not shrink it)', async () => {
  // an iPhone's keyboard: the page keeps its height, only the visible part gets shorter, and may be left shifted
  const init = () => {
    const t = new EventTarget();
    const vv = { kb: 0, off: 0, get height() { return window.innerHeight - this.kb - this.off; }, get width() { return window.innerWidth; }, get offsetTop() { return this.off; }, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1,
      addEventListener: (...a) => t.addEventListener(...a), removeEventListener: (...a) => t.removeEventListener(...a), dispatchEvent: (e) => t.dispatchEvent(e) };
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    window.__keyboard = (kb, off = 0) => { vv.kb = kb; vv.off = off; t.dispatchEvent(new Event('resize')); t.dispatchEvent(new Event('scroll')); };
  };
  const { page, ctx, errors } = await open({ query: '?scene=lost', init });
  try {
    await toTheYes(page);
    const field = page.getByTestId('move-typed');
    for (const [kb, off] of [[KEYBOARD, 0], [300, 56]]) {
      await field.focus();
      await page.evaluate(([kb, off]) => window.__keyboard(kb, off), [kb, off]);
      await page.waitForTimeout(600);
      const top = off, bottom = PHONE.height - kb;
      const e = await edgesOf(page);
      const f = await box(field);
      assert.ok(f.y >= e.body.top && f.y + f.height <= e.body.bottom, `the field (${f.y}) is inside the part that scrolls (${e.body.top}–${e.body.bottom})`);
      assert.ok(f.y + f.height <= bottom, `the field is above the keyboard (${f.y + f.height} of ${bottom})`);
      assert.ok(e.title.top >= top && e.x.top >= top, 'the title and the X are still on screen');
      assert.ok(e.actions.bottom <= bottom, `the buttons are above the keyboard (${e.actions.bottom} of ${bottom})`);
    }
    await field.fill('MacBook Pro 6');
    assert.match(await page.getByTestId('move-typed-says').innerText(), /That is the one/);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

// ---- nobody answers, the agents come back, the account key is told (2026-12-12; practice scenes 5, 6 and 7) ----
// the first conversation of a project, by the project's name
const openFirstOf = async (page, project, phone = true) => {
  if (phone) await page.getByRole('tab', { name: 'Chats' }).tap();
  else await page.getByRole('radio', { name: 'Projects' }).click();
  await page.waitForTimeout(400);
  // a project with one conversation is one row, and a tap opens it (2026-12-13); one with more shows its
  // conversations under it (expanded): the first of them is tapped, as before
  const field = page.getByLabel(`Message ${project}`);
  const nextIsConv = await page.evaluate((name) => {
    const all = [...document.querySelectorAll('[data-project], [data-conversation]')].filter((e) => e.offsetParent !== null);
    const at = all.findIndex((e) => e.getAttribute('data-project') === name);
    return at >= 0 && !!all[at + 1]?.hasAttribute('data-conversation');
  }, project);
  const row = nextIsConv
    ? page.locator(`[data-project="${project}"]:visible`).first().locator('xpath=following::*[@data-conversation][1]')
    : page.locator(`[data-project="${project}"]:visible`).first();
  await row.scrollIntoViewIfNeeded();
  if (phone) await row.tap({ position: { x: 60, y: 14 } });
  else await row.click({ position: { x: 60, y: 14 } });
  await field.waitFor();
  await page.waitForTimeout(500);
};
const say = async (page, project, text) => {
  const field = page.getByLabel(`Message ${project}`);
  await field.tap();
  await field.fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).tap();
  await page.getByLabel('Messages').getByText(text).last().waitFor();
};
const backToList = async (page) => {
  await page.getByRole('button', { name: 'Back' }).first().tap();
  await page.waitForTimeout(400);
};

test('the agents found on this computer: they wait for the device with the key, come back by themselves, and each has an Undo (scene 5)', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=agents&pace=0.5' });
  try {
    await page.getByRole('tab', { name: 'Account' }).tap();
    const found = page.getByTestId('agents-found');
    await found.waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('agents-found-line').innerText(), '3 waiting for Guy phone · 1 left as found');
    assert.match(await found.innerText(), /@peardrive\s+PearDrive · its key is in peardrive\s+waits for Guy phone/);
    assert.match(await page.getByTestId('agents-found-note').innerText(), /under the key it had[\s\S]*once Guy phone has seen it/);
    assert.equal(await found.getByRole('button').count(), 0, 'nothing to press while they wait');

    // the phone sees this computer; each agent is signed in, in turn, and the page says so once with its Undo
    await page.getByText('@peardrive is back in PearDrive').waitFor({ timeout: 15_000 });
    await page.getByTestId('agent-undo-house-manager').waitFor({ timeout: 15_000 });
    assert.equal(await page.getByTestId('agents-found-line').innerText(), '3 back · 1 left as found');
    assert.match(await found.innerText(), /@old-experiment[\s\S]*no project of this account is bound to that folder; its key stays where it is\s+no project/);
    assert.equal(await page.getByTestId('agent-undo-old-experiment').count(), 0, 'a key no project knows is left alone');

    // Undo takes one out again; nothing is lost, it comes back the same way
    await page.getByTestId('agent-undo-pearcast').tap();
    await page.getByTestId('agent-back-pearcast').waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('agents-found-line').innerText(), '2 back · 1 taken out · 1 left as found');
    await page.getByTestId('agent-back-pearcast').tap();
    await page.getByTestId('agent-undo-pearcast').waitFor({ timeout: 6000 });
    assert.equal(await page.getByTestId('agents-found-line').innerText(), '3 back · 1 left as found');
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('a conversation whose agent is on its way back says so above the field, asks nothing, and answers again once it is back (scene 5)', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=agents&pace=0.6' });
  try {
    await openThread(page);
    const strip = page.getByTestId('silence');
    await strip.waitFor({ timeout: 3000 });
    assert.match(await strip.innerText(), /@peardrive is coming back\s+This computer signs it in by itself, once Guy phone has seen this computer\. Nothing to do here\./);
    assert.equal(await page.getByTestId('silence-fix').count(), 0);
    const [s, f] = [await box(strip), await box(page.getByLabel('Message PearDrive'))];
    assert.ok(s.y + s.height <= f.y, 'the notice stands above the field');
    assert.ok(s.x >= 0 && s.x + s.width <= PHONE.width, 'and inside the phone');
    await strip.waitFor({ state: 'detached', timeout: 20_000 });
    await say(page, 'PearDrive', 'Are you back?');
    await page.getByText('mock reply to').first().waitFor({ timeout: 8000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('the device with the account key is told: Home counts the agents its computers signed in; Account undoes one, allows it again, and forbids a computer (scene 6)', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=told' });
  try {
    const notice = page.getByTestId('agents-back');
    await notice.waitFor({ timeout: 3000 });
    assert.match(await notice.innerText(), /3 agents are back in their projects\s+Signed in by MacBook Pro 6, \d minutes ago\. Each one can be undone\.\s+Review/);
    const n = await box(notice);
    assert.ok(n.x >= 0 && n.x + n.width <= PHONE.width, 'the notice is inside the phone');
    await page.getByTestId('agents-back-review').tap();
    const list = page.getByTestId('agent-notices');
    await list.waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('agent-notices-line').innerText(), '3 in · each can be undone');
    assert.match(await list.innerText(), /@pearcast\s+pearcast · signed in by MacBook Pro 6, \d minutes ago\s+Undo/);

    await page.getByTestId('notice-undo-pearcast').tap();
    await page.getByTestId('notice-allow-pearcast').waitFor({ timeout: 4000 });
    assert.equal(await page.getByTestId('agent-notices-line').innerText(), '2 in · each can be undone');

    // a computer that may not sign its agents in any more: the switch is off, the agents already in stay
    const signers = page.getByTestId('agent-signers');
    const zorin = signers.getByRole('switch', { name: 'zorin may sign its agents in' });
    // PearKit's Toggle says on or off by its colour only on the web (no aria-checked): read the track
    const isOn = (sw) => sw.evaluate((el) => /\bbg-primary(\s|$)/.test(el.firstElementChild?.className ?? ''));
    assert.equal(await isOn(zorin), true);
    await zorin.tap();
    await page.waitForTimeout(600);
    assert.equal(await isOn(zorin), false);
    assert.equal(await isOn(signers.getByRole('switch', { name: 'MacBook Pro 6 may sign its agents in' })), true);

    // the project it was taken out of says so, and this device lets it in again from there
    await openFirstOf(page, 'pearcast');
    const strip = page.getByTestId('silence');
    assert.match(await strip.innerText(), /@pearcast was taken out\s+You undid it\. Its computer cannot sign it in again until you allow it\.\s+Allow again/);
    await say(page, 'pearcast', 'Anyone?');
    await page.waitForTimeout(2500);
    assert.equal(await page.getByText('mock reply to').count(), 0, 'nobody answers while it is out');
    await page.getByTestId('silence-fix').tap();
    await strip.waitFor({ state: 'detached', timeout: 5000 });
    await backToList(page);

    // looked at: Home asks nothing more
    await page.getByRole('tab', { name: 'Home' }).tap();
    await page.waitForTimeout(500);
    assert.equal(await page.getByTestId('agents-back').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('nobody answers: each project says why above the field, with the one thing to do, or none when there is nothing to do here (scene 7)', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=silent' });
  try {
    const strip = page.getByTestId('silence');
    const fix = page.getByTestId('silence-fix');

    // stopped: what it said, Start again, and it answers
    await openFirstOf(page, 'PearDrive');
    assert.match(await strip.innerText(), /@peardrive stopped\s+It said: Claude Code process exited with code 1\. Starting it again keeps its place in this conversation\.\s+Start again/);
    await say(page, 'PearDrive', 'Hello?');
    await page.waitForTimeout(2500);
    assert.equal(await page.getByText('mock reply to').count(), 0, 'a stopped agent says nothing');
    await fix.tap();
    await strip.waitFor({ state: 'detached', timeout: 6000 });
    await say(page, 'PearDrive', 'And now?');
    await page.getByText('mock reply to').first().waitFor({ timeout: 8000 });
    await backToList(page);

    // its computer is off: who, where, since when; nothing to press
    await openFirstOf(page, 'Lessons');
    assert.match(await strip.innerText(), /@lessons runs on zorin, which is off\s+Last seen 2 days ago\. It reads what you write and answers when that computer is on again\./);
    assert.equal(await fix.count(), 0);
    await backToList(page);

    // forgotten by this computer, the key still in the folder: it comes back as itself
    await openFirstOf(page, 'House Manager');
    assert.match(await strip.innerText(), /@house-manager is not running[\s\S]*It comes back as itself\.\s+Bring it back/);
    await fix.tap();
    await strip.waitFor({ state: 'detached', timeout: 6000 });
    await backToList(page);

    // the service is signed out: Sign in opens the place where that is done
    await openFirstOf(page, 'pearcast');
    assert.match(await strip.innerText(), /Claude is signed out on this computer\s+@pearcast thinks with Claude\. It answers again as soon as this computer is signed in\.\s+Sign in/);
    await fix.tap();
    await page.getByText('Connect your AI').first().waitFor({ timeout: 4000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('a project with no agent: Add agent opens at the last step, named after the project, in its folder, and Go puts it there (scene 7)', async () => {
  const { page, ctx, errors } = await open({ query: '?scene=silent' });
  try {
    await openFirstOf(page, 'Notes');
    const strip = page.getByTestId('silence');
    assert.match(await strip.innerText(), /No agent in this project\s+People here can read and answer you\. Nothing else will\.\s+Add agent/);
    await page.getByTestId('silence-fix').tap();
    const sheet = page.getByTestId('add-agent');
    await sheet.waitFor({ timeout: 4000 });
    await page.waitForTimeout(600);
    assert.match(await sheet.innerText(), /Add an agent to Notes[\s\S]*Where it lives\s+macbook[\s\S]*Which agent\s+Claude[\s\S]*Name\s+notes[\s\S]*Go/);
    assert.equal(await sheet.getByText('Which projects').count(), 0, 'the project is not asked: it is this one');
    assert.equal(await page.getByTestId('add-agent-where').innerText(), "It works in this project's folder on macbook and reads every conversation here.");
    const [go, sh] = [await box(page.getByTestId('add-agent-done')), await box(sheet)];
    assert.ok(go.y + go.height <= PHONE.height && go.x + go.width <= sh.x + sh.width, 'Go is on screen, inside the window');
    await page.getByTestId('add-agent-done').tap();
    await page.getByText('@notes is in Notes').waitFor({ timeout: 6000 });
    await strip.waitFor({ state: 'detached', timeout: 4000 });
    await say(page, 'Notes', 'Welcome.');
    await page.getByText('mock reply to').first().waitFor({ timeout: 8000 });
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test('on the desktop: the same notice above the field and in the project\'s settings; Home in the sidebar tells the account key and Review opens the account (scenes 6 and 7)', async () => {
  const silent = await open({ phone: false, query: '?scene=silent' });
  try {
    const { page } = silent;
    await openFirstOf(page, 'House Manager', false);
    const strips = page.getByTestId('silence');
    await strips.first().waitFor({ timeout: 3000 });
    assert.match(await strips.first().innerText(), /@house-manager is not running/);
    const [s, f] = [await box(strips.first()), await box(page.getByLabel('Message House Manager'))];
    assert.ok(s.y + s.height <= f.y, 'above the field');
    await page.getByTestId('silence-fix').first().click();
    await strips.first().waitFor({ state: 'detached', timeout: 6000 });
    assert.deepEqual(silent.errors, []);
  } finally {
    await silent.ctx.close();
  }
  const told = await open({ phone: false, query: '?scene=told' });
  try {
    const { page } = told;
    const notice = page.getByTestId('agents-back').first();
    await notice.waitFor({ timeout: 3000 });
    assert.match(await notice.innerText(), /3 agents are back in their projects/);
    await page.getByTestId('agents-back-review').first().click();
    await page.getByTestId('agent-notices').waitFor({ timeout: 4000 });
    assert.deepEqual(told.errors, []);
  } finally {
    await told.ctx.close();
  }
});
