// Screenshots of the mock app (npm run dev:mock on :5180) at desktop and phone sizes → app/screens/.
// Each shot also exercises a flow and throws when something expected is missing.
// Usage: node scripts/screens.mjs [baseUrl] [only]   (only: a pattern of shot names, e.g. 'delete|swipe')
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://127.0.0.1:5180/app/';
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screens');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const errors = [];
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;

// `query`: the mock's scenario flags (src/mock/index.ts), e.g. 'holder=0' for a device without the owner's key
async function shot(name, { width, height, scheme = 'dark', before, mobile = false, permissions = [], query = '' }) {
  if (only && !only.test(name)) return;
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, permissions });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: console ${m.text().slice(0, 200)}`); });
  await page.goto(query ? `${base}?${query}` : base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1700); // the mock's feed events (an approval, a mention) arrive within 1.5 s
  try {
    if (before) await before(page);
  } catch (e) {
    errors.push(`${name}: ${e.message.split('\n')[0]}`);
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  await ctx.close();
  console.log('saved', name);
}

const must = async (page, locator, what) => {
  if (!(await locator.count())) throw new Error(`missing: ${what}`);
};
const openRedesign = async (page, tap = false) => {
  const projects = page.getByRole('radio', { name: 'Projects' });
  if (await projects.count()) { await projects.click(); await page.waitForTimeout(400); }
  const row = page.getByText('Redesign the share row').first();
  await (tap ? row.tap() : row.click());
  await page.waitForTimeout(700);
};

// the phone's dock: its tabs are named for a screen reader (exact: "Settings" is not a conversation's "Project settings")
const dockTo = async (page, name) => { await page.getByRole('tab', { name, exact: true }).tap(); await page.waitForTimeout(600); };
const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844, mobile: true };

await shot('desktop-home', { ...desktop, before: async (page) => { await must(page, page.getByText('Needs you'), 'the Home blocks in the sidebar'); await must(page, page.getByText('wants to log in'), 'the approval in Needs you'); } });
await shot('desktop-activity', { ...desktop, before: async (page) => { await page.getByRole('radio', { name: 'Activity' }).click(); await page.waitForTimeout(400); await must(page, page.getByText('mentioned you'), 'the mention in Activity'); } });
await shot('desktop-dark', { ...desktop, before: openRedesign });
await shot('desktop-light', { ...desktop, scheme: 'light', before: openRedesign });
// The gap in the page's lit edge is the open tab, at any window width (Guy, 2026-12-01: the gap stayed where it
// was while the tabs moved with the window). PearKit's row draws the edge in pieces, each with a name to find it by.
const edgeMeetsTab = async (page, width) => {
  const at = await page.evaluate(() => {
    const box = (e) => { const r = e?.getBoundingClientRect(); return r ? { left: r.left, right: r.right, top: r.top } : null; };
    const list = document.querySelector('[aria-label="Chat, files, project settings"]');
    const piece = (id) => box(document.querySelector('[data-testid="pk-folder-edge-' + id + '"]'));
    return { tab: box(list?.querySelector('[role="tab"][aria-selected="true"]')), strip: box(list), framed: box(document.querySelector('[data-folder-page]')?.parentElement), before: piece('before'), after: piece('after'), leading: piece('leading'), trailing: piece('trailing') };
  });
  for (const [k, v] of Object.entries(at)) if (!v) throw new Error(`missing at ${width} wide: the tabs' ${k}`);
  const near = (a, b, what) => { if (Math.abs(a - b) > 1) throw new Error(`at ${width} wide ${what}: ${Math.round(a * 10) / 10} against ${Math.round(b * 10) / 10}`); };
  near(at.before.right, at.tab.left, 'the edge does not stop at the open tab\'s left side');
  near(at.after.left, at.tab.right, 'the edge does not start again at the open tab\'s right side');
  near(at.leading.right, at.strip.left, 'the edge breaks between the title and the tabs');
  near(at.trailing.left, at.strip.right, 'the edge breaks between the tabs and the debug button');
  near(at.leading.left, at.framed.left + 13, 'the edge does not reach the page\'s top-left corner');
  near(at.trailing.right, at.framed.right - 13, 'the edge does not reach the page\'s top-right corner');
  near(at.before.top, at.framed.top, 'the edge is not in the page\'s first row');
  return at.tab.left;
};
await shot('desktop-tabs-travel', {
  width: 1100,
  height: 700,
  before: async (page) => {
    await openRedesign(page);
    const narrow = await edgeMeetsTab(page, 1100);
    await page.setViewportSize({ width: 1600, height: 700 });
    await page.waitForTimeout(500);
    const wide = await edgeMeetsTab(page, 1600);
    if (wide - narrow < 400) throw new Error(`the tabs did not move with the window (${Math.round(narrow)} then ${Math.round(wide)})`);
    await page.getByRole('tab', { name: 'Project settings', exact: true }).click();
    await page.waitForTimeout(400);
    await edgeMeetsTab(page, 1600);
    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForTimeout(500);
    await edgeMeetsTab(page, 900);
  },
});
await shot('desktop-message-actions', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await page.getByRole('button', { name: /Actions$/ }).last().click();
    await page.waitForTimeout(300);
    await must(page, page.getByRole('button', { name: 'React 👍' }), 'the emoji row on a tapped message'); // emoji-ok: a reaction
  },
});
// The files page is PearKit's FileViews, in its three views, with the download bar of a file on its way
// (Guy, 2026-12-01). The conversation's places are folder tabs drawn as icons.
const openFiles = async (page, tap = false) => {
  const tab = page.getByRole('tab', { name: 'Files' }).first();
  await (tap ? tab.tap() : tab.click());
  await page.waitForTimeout(700);
  // a file that is here has a tick and no word; nothing on the page says "Active" (Guy, 2026-12-01)
  await must(page, page.getByRole('button', { name: /^share-row\.png, on this device$/ }), 'a file that is here, told as on this device');
  await must(page, page.getByRole('button', { name: /^standup-2026-11-30\.m4a, Downloading 48%/ }), 'the file on its way, with its number');
  await must(page, page.getByRole('button', { name: /^old-build\.zip, Not downloaded/ }), 'the file nobody online has');
  for (const word of ['Active', 'Unavailable', 'Download all']) if (await page.getByText(word, { exact: true }).count()) throw new Error(`the files page still says "${word}"`);
};
const filesIn = async (page, view, tap = false) => {
  const pick = page.getByRole('tab', { name: `${view} view` });
  await (tap ? pick.tap() : pick.click());
  await page.waitForTimeout(500);
  const mode = await page.locator('[data-files-view]').getAttribute('data-files-view');
  if (mode !== view.toLowerCase()) throw new Error(`asked for the ${view} view, the page says ${mode}`);
};
// the open tab runs on into its page: its bottom meets the page's top, and the page is as wide as the row above it
const tabJoinsPage = async (page, name) => {
  const tab = await page.getByRole('tab', { name, exact: true }).first().boundingBox();
  const sel = await page.getByRole('tab', { name, exact: true }).first().getAttribute('aria-selected');
  if (sel !== 'true') throw new Error(`the ${name} tab is not the open one`);
  const framed = await page.locator('[data-folder-page]').first().boundingBox();
  if (!tab || !framed) throw new Error('missing: the tab or its page');
  if (Math.abs(tab.y + tab.height - framed.y) > 2.5) throw new Error(`the ${name} tab ends at ${Math.round(tab.y + tab.height)} and its page starts at ${Math.round(framed.y)}: they do not join`);
};
await shot('desktop-files', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await tabJoinsPage(page, 'Chat');
    await openFiles(page);
    await tabJoinsPage(page, 'Files');
    await filesIn(page, 'List');
    await must(page, page.getByRole('progressbar'), 'the download bar of the file on its way');
    // the three places are icons: their names are for a screen reader, not on the screen
    for (const word of ['Chat', 'Files', 'Project settings']) if (await page.getByRole('tab', { name: word, exact: true }).getByText(word, { exact: true }).count()) throw new Error(`the ${word} tab shows its name; it is meant to be its icon alone`);
  },
});
await shot('desktop-files-expanded', { ...desktop, before: async (page) => { await openRedesign(page); await openFiles(page); await filesIn(page, 'Expanded'); await must(page, page.getByRole('button', { name: 'More options for share-row.png' }), 'the more button of the expanded view'); } });
await shot('desktop-files-grid', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'Grid');
    // the grid counts its columns from the page's width: a wide page must not show three giant tiles
    await page.waitForTimeout(300);
    const tile = await page.getByRole('button', { name: /^transfer-speeds\.csv/ }).boundingBox();
    if (!tile || tile.width > 240) throw new Error(`a grid tile is ${Math.round(tile?.width ?? 0)}px wide on the desktop: the page's width was not measured`);
  },
});
await shot('desktop-files-download', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'List');
    // a touch on a file that is not here downloads it: its bar moves, then it is here
    await page.getByRole('button', { name: /^transfer-speeds\.csv, Not downloaded/ }).click();
    await page.getByRole('button', { name: /^transfer-speeds\.csv, Downloading/ }).waitFor({ timeout: 3000 });
    await page.getByRole('button', { name: /^transfer-speeds\.csv, on this device$/ }).waitFor({ timeout: 5000 });
    // one nobody has says why
    await page.getByRole('button', { name: /^old-build\.zip, Not downloaded/ }).click();
    await page.getByRole('button', { name: /^old-build\.zip, .*Nobody online has it/ }).waitFor({ timeout: 3000 });
    // the menu of a file (a long press, or the more button)
    await page.getByRole('button', { name: /^walkthrough\.mp4/ }).click({ delay: 700 });
    await must(page, page.getByRole('menuitem', { name: 'Download to this device' }), 'the file\'s menu');
  },
});
// A touch on a file that is here opens it (Guy, 2026-12-01: "I want to click to open it"): Markdown drawn as
// Markdown, a log as text, and nothing is ever copied as a link.
const openDocument = async (page, name, tap = false) => {
  const row = page.getByRole('button', { name: new RegExp(`^${name.replace(/\./g, '\\.')}, on this device$`) });
  await (tap ? row.tap() : row.click());
  await page.getByLabel(`Reading ${name}`).waitFor({ timeout: 3000 });
  if (await page.getByText('Link copied').count()) throw new Error('a touch on a file copied a link');
};
await shot('desktop-file-markdown', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'List');
    await openDocument(page, 'app-spaces-standard.md');
    await must(page, page.getByRole('heading', { name: 'App spaces: the standard' }), 'the Markdown file\'s heading, drawn as a heading');
    await must(page, page.getByRole('button', { name: 'Save a copy' }), 'the save button on a computer');
    if (await page.getByText('# App spaces').count()) throw new Error('the Markdown is shown as its source');
  },
});
await shot('desktop-file-text', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'List');
    await openDocument(page, 'sync-trace.log');
    await must(page, page.getByText(/peer zorin slow: 41 kB\/s/).first(), 'the log\'s lines');
    // Escape closes the reader, and the page is under it as it was
    await page.keyboard.press('Escape');
    await page.getByLabel('Reading sync-trace.log').waitFor({ state: 'detached', timeout: 2000 });
    await openDocument(page, 'sync-trace.log');
  },
});
await shot('desktop-file-no-preview', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'List');
    await openDocument(page, 'measurements.pdf');
    await must(page, page.getByText('No preview for this kind of file'), 'the page for a kind with no reader');
  },
});
// A file is taken off this device from its menu, after a question; it then says "Not downloaded", and a touch
// brings it back.
await shot('desktop-file-remove', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'Expanded');
    await page.getByRole('button', { name: 'More options for sync-trace.log' }).click();
    await must(page, page.getByRole('menuitem', { name: 'Open' }), 'Open in the menu of a file that is here');
    await must(page, page.getByRole('menuitem', { name: 'Save a copy' }), 'Save a copy on a computer');
    if (await page.getByRole('menuitem', { name: /link/i }).count()) throw new Error('the menu still offers a link');
    await page.getByRole('menuitem', { name: 'Remove from this device' }).click();
    await must(page, page.getByText('Remove sync-trace.log from this device?'), 'the question before a file is removed');
  },
});
await shot('desktop-file-removed', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await openFiles(page);
    await filesIn(page, 'Expanded');
    await page.getByRole('button', { name: 'More options for sync-trace.log' }).click();
    await page.getByRole('menuitem', { name: 'Remove from this device' }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await page.getByRole('button', { name: /^sync-trace\.log, Not downloaded/ }).waitFor({ timeout: 3000 });
    await must(page, page.getByText('Removed from this device'), 'the word that it was removed');
    // asked for again, it comes back
    await page.getByRole('button', { name: /^sync-trace\.log, Not downloaded/ }).click();
    await page.getByRole('button', { name: /^sync-trace\.log, on this device$/ }).waitFor({ timeout: 6000 });
  },
});
await shot('phone-file-markdown', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    await openFiles(page, true);
    await openDocument(page, 'app-spaces-standard.md', true);
    await must(page, page.getByRole('heading', { name: 'App spaces: the standard' }), 'the Markdown file on the phone');
    // a phone has nowhere to save a copy to yet, and a copied link was of no use: no such button
    if (await page.getByRole('button', { name: 'Save a copy' }).count()) throw new Error('the phone offers Save a copy');
  },
});
await shot('phone-file-menu', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    await openFiles(page, true);
    await filesIn(page, 'Expanded', true);
    await page.getByRole('button', { name: 'More options for app-spaces-standard.md' }).tap();
    await must(page, page.getByRole('menuitem', { name: 'Remove from this device' }), 'the phone\'s menu of a file that is here');
    for (const gone of ['Copy its link', 'Save a copy']) if (await page.getByRole('menuitem', { name: gone }).count()) throw new Error(`the phone's menu still offers "${gone}"`);
  },
});
await shot('phone-files', { ...phone, before: async (page) => { await dockTo(page, 'Projects'); await openRedesign(page, true); await openFiles(page, true); await tabJoinsPage(page, 'Files'); await filesIn(page, 'Expanded', true); } });
await shot('phone-files-grid', { ...phone, before: async (page) => { await dockTo(page, 'Projects'); await openRedesign(page, true); await openFiles(page, true); await filesIn(page, 'Grid', true); } });
await shot('desktop-menu', {
  ...desktop,
  before: async (page) => {
    await page.getByRole('radio', { name: 'Projects' }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'PearDrive actions' }).click();
    await page.waitForTimeout(300);
    await must(page, page.getByRole('menuitem', { name: 'Move to organization…' }), 'the project menu');
  },
});
await shot('desktop-new-project', {
  ...desktop,
  before: async (page) => {
    await page.getByRole('radio', { name: 'Projects' }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('menuitem', { name: 'New project' }).click();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Notes app');
    await page.getByRole('button', { name: 'Anjou', exact: true }).click();
    await page.waitForTimeout(300);
    // Anjou has its own folder: offered first, with the default beside it, and the question until a default is chosen
    await must(page, page.getByText('~/Anjou', { exact: true }), "the organization's folder");
    await must(page, page.getByText('Will be created in ~/Anjou/notes-app'), 'the path under the organization folder');
    await must(page, page.getByText('Where should projects go on this computer?'), 'the question about the default folder');
  },
});
await shot('desktop-profile', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    // the seats are on the settings tab's page
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.getByRole('button', { name: '@rkeychat' }).first().click();
    await page.waitForTimeout(500);
    await must(page, page.getByText('Role in this project'), 'the bot profile');
  },
});
await shot('desktop-settings', {
  ...desktop,
  before: async (page) => {
    await page.getByText('Settings', { exact: true }).last().click();
    await page.waitForTimeout(700);
    await must(page, page.getByText('Default projects folder'), 'the settings page');
  },
});
await shot('desktop-project-folders', {
  ...desktop,
  before: async (page) => {
    await page.getByText('Settings', { exact: true }).last().click();
    await page.waitForTimeout(700);
    await page.getByText('Project folders', { exact: true }).scrollIntoViewIfNeeded();
    await must(page, page.getByText('New projects in Anjou can go here.'), 'the Anjou folder connected');
    await page.getByRole('textbox', { name: 'Add a project folder' }).fill('~/BitcoinAudible');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.waitForTimeout(500);
    await must(page, page.getByText('~/BitcoinAudible', { exact: true }), 'the added folder');
    await page.getByText('Project folders', { exact: true }).scrollIntoViewIfNeeded();
  },
});

await shot('desktop-debug-note', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await page.getByRole('button', { name: 'Start a debug note' }).first().click();
    await page.waitForTimeout(1600);
    await page.getByRole('button', { name: /Actions$/ }).last().click();
    await page.waitForTimeout(500);
    await must(page, page.getByRole('button', { name: /^Stop the debug note/ }), 'the running note on the button');
  },
});

// ── Removing and deleting (docs/removing-and-deleting.md; Guy's note 2026-11-30T16-43-12) ──

// A menu hangs from its row's ⋯ however it was asked for. A right click once opened it in the middle of the window.
const hangsFrom = async (page, button, what) => {
  const b = await button.boundingBox();
  const m = await page.getByRole('menuitem').first().boundingBox();
  if (!b || !m) throw new Error(`missing: ${what}`);
  const below = m.y >= b.y + b.height - 4 && m.y <= b.y + b.height + 30;
  const above = m.y < b.y;
  if ((!below && !above) || Math.abs(m.x + m.width - (b.x + b.width)) > 40) throw new Error(`${what} opened at ${Math.round(m.x)},${Math.round(m.y)}, away from its ⋯ at ${Math.round(b.x)},${Math.round(b.y)}`);
};
const toProjects = async (page) => { await page.getByRole('radio', { name: 'Projects' }).click(); await page.waitForTimeout(400); };

await shot('desktop-project-right-click', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    await page.locator('[data-project="PearDrive"]').click({ button: 'right', position: { x: 60, y: 14 } });
    await page.waitForTimeout(300);
    await must(page, page.getByRole('menuitem', { name: 'Delete space for everyone…' }), 'Delete space for everyone, on the device that holds the key');
    await hangsFrom(page, page.getByRole('button', { name: 'PearDrive actions' }), "the project's right-click menu");
  },
});
await shot('desktop-conversation-right-click', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    const row = page.locator('[data-conversation="Redesign the share row"]');
    await row.click({ button: 'right', position: { x: 80, y: 14 } });
    await page.waitForTimeout(300);
    await must(page, page.getByRole('menuitem', { name: 'Delete' }), 'Delete in the conversation menu');
    await must(page, page.getByRole('menuitem', { name: 'Archive' }), 'Archive in the conversation menu');
    await hangsFrom(page, page.getByRole('button', { name: 'Redesign the share row actions' }), "the conversation's right-click menu");
  },
});
await shot('desktop-conversation-more', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    const row = page.locator('[data-conversation="Redesign the share row"]');
    await row.hover();
    await page.waitForTimeout(200);
    const more = page.getByRole('button', { name: 'Redesign the share row actions' });
    if ((await more.evaluate((n) => getComputedStyle(n.parentElement).opacity)) !== '1') throw new Error('the conversation ⋯ does not show under the pointer');
    await more.click();
    await page.waitForTimeout(300);
    await must(page, page.getByRole('menuitem', { name: 'Rename' }), 'Rename in the conversation menu');
  },
});
await shot('desktop-delete-conversation', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    await page.locator('[data-conversation="Redesign the share row"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.waitForTimeout(300);
    // it has messages, so it asks first
    await must(page, page.getByText('Delete Redesign the share row?'), 'the question before deleting a conversation with messages');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForTimeout(500);
    if (await page.locator('[data-conversation="Redesign the share row"]').count()) throw new Error('the deleted conversation is still in the list');
    await must(page, page.getByRole('button', { name: 'Undo' }), 'Undo on the deleted toast');
  },
});
await shot('desktop-delete-conversation-undo', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    await page.locator('[data-conversation="Redesign the share row"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForTimeout(500);
    await must(page, page.locator('[data-conversation="Redesign the share row"]'), 'the conversation back after Undo');
  },
});
await shot('desktop-delete-space', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    await page.getByRole('button', { name: 'PearDrive actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete space for everyone…' }).click();
    await page.waitForTimeout(300);
    await must(page, page.getByText('Delete PearDrive for everyone?'), 'the delete-for-everyone question');
    // the name is typed as the yes
    if (await page.getByTestId('remove-project-confirm').isEnabled()) throw new Error('Delete space works before the name is typed');
    const files = page.getByRole('switch', { name: 'Also move the folder to the Trash' });
    await must(page, files, 'the folder switch, on the device that holds the folder');
    if ((await files.getAttribute('aria-checked')) === 'true') throw new Error('the folder switch starts on: files must only go when asked');
  },
});
await shot('desktop-remove-space', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    await page.getByRole('button', { name: 'PearDrive actions' }).click();
    await page.getByRole('menuitem', { name: 'Remove from this device' }).click();
    await page.waitForTimeout(300);
    await must(page, page.getByText('Remove PearDrive from this device?'), 'the remove question');
    await must(page, page.getByText(/holds its owner key/), 'the warning that this device holds the owner key');
  },
});
await shot('desktop-proposal', {
  ...desktop,
  query: 'proposal=1',
  before: async (page) => {
    await must(page, page.getByText(/proposed deleting pearcast and its files/), 'the proposal under Needs you');
    await page.getByRole('button', { name: 'Review' }).first().click();
    await page.waitForTimeout(300);
    await must(page, page.getByText('Delete pearcast?'), 'the proposal dialog');
    await must(page, page.getByRole('button', { name: 'Approve and delete' }), 'Approve on the device that holds the space');
    await must(page, page.getByRole('switch', { name: 'Move the folder to the Trash' }), 'the folder switch on the proposal');
  },
});
await shot('desktop-proposal-approved', {
  ...desktop,
  query: 'proposal=1',
  before: async (page) => {
    await page.getByRole('button', { name: 'Review' }).first().click();
    await page.getByRole('button', { name: 'Approve and delete' }).click();
    await page.waitForTimeout(600);
    await toProjects(page);
    if (await page.locator('[data-project="pearcast"]').count()) throw new Error('pearcast is still listed after its deletion was approved');
    if (await page.getByText(/proposed deleting pearcast/).count()) throw new Error('the proposal stayed in the feed after it was approved');
  },
});
await shot('desktop-closed-space', {
  ...desktop,
  before: async (page) => {
    await toProjects(page);
    await must(page, page.getByText('Deleted by @jeffrey'), 'the deleted mark on a closed space');
    await page.locator('[data-project="Cabin trip"]').click({ position: { x: 60, y: 14 } });
    await page.waitForTimeout(600);
    await must(page, page.locator('[data-closed]'), 'the note where the composer was');
    if (await page.getByPlaceholder('Message Cabin trip').count()) throw new Error('a deleted space still has a composer');
    await page.getByRole('button', { name: 'Cabin trip actions' }).click();
    await page.waitForTimeout(300);
    if ((await page.getByRole('menuitem').count()) !== 1) throw new Error('a deleted space offers more than removing it');
  },
});
// The project's settings are the conversation's third tab (they were a panel beside the messages until 2026-12-01).
await shot('desktop-project-settings', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.waitForTimeout(500);
    await must(page, page.locator('[data-project-settings]'), 'the project\'s settings');
    await tabJoinsPage(page, 'Project settings');
    if (await page.getByPlaceholder(/^Message /).count()) throw new Error('the composer shows under the settings');
    // the debug button sits level with the tabs beside it, and says what it is
    const debug = await page.getByRole('button', { name: /^Start a debug note/ }).first().boundingBox();
    const files = await page.getByRole('tab', { name: 'Files' }).first().boundingBox();
    const off = Math.abs(debug.y + debug.height / 2 - (files.y + files.height / 2));
    if (off > 6) throw new Error(`the debug button is ${off.toFixed(1)}px off the centre line of the tabs`);
    await must(page, page.getByText('Debug', { exact: true }), 'the word on the debug button');
    // ⌘I goes back to the chat, and again to the settings
    await page.keyboard.press('Meta+i');
    await page.waitForTimeout(300);
    await tabJoinsPage(page, 'Chat');
    await page.keyboard.press('Meta+i');
    await page.waitForTimeout(300);
    await tabJoinsPage(page, 'Project settings');
  },
});

// Inviting someone: one button, and what it gives is a pearcore:// link, good once (docs/links.md). No other
// kind of link or code is on the page, before or after.
await shot('desktop-project-invite', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await page.getByRole('tab', { name: 'Project settings' }).click();
    await page.waitForTimeout(500);
    const oldTag = new RegExp('\\b' + 'rk' + '[a-z]1\\.');
    const settings = page.locator('[data-project-settings]');
    if (oldTag.test(await settings.innerText())) throw new Error('an old link code is on the project\'s settings');
    await must(page, page.getByTestId('project-invite'), 'the Invite someone button');
    await page.getByTestId('project-invite').click();
    await page.waitForTimeout(500);
    const shown = page.getByTestId('project-invitation');
    await must(page, shown, 'the invitation');
    const text = await shown.innerText();
    if (!/pearcore:\/\//.test(text)) throw new Error(`the invitation is not a pearcore:// link: ${text.slice(0, 80)}`);
    if (oldTag.test(text)) throw new Error('the invitation shows an old link code');
    if (!/Good once, for (an hour|\d+ minutes)/.test(text)) throw new Error(`the invitation does not say how long it is good for: ${text.slice(0, 200)}`);
    await shown.scrollIntoViewIfNeeded();
  },
});
await shot('phone-home', {
  ...phone,
  before: async (page) => {
    await must(page, page.getByText('Needs you'), 'the Needs-you block');
    await must(page, page.getByText('wants to log in'), 'the approval in Needs you');
    await must(page, page.getByRole('tab', { name: 'Projects' }), 'the dock');
    // the dock sits on the bottom edge, across the screen, its icons larger and without words (Guy, 2026-12-01)
    const bar = await page.getByRole('tablist').last().boundingBox();
    if (Math.abs(bar.y + bar.height - phone.height) > 1) throw new Error(`the dock ends at ${Math.round(bar.y + bar.height)}, not on the bottom edge (${phone.height})`);
    if (bar.width < phone.width - 2) throw new Error(`the dock is ${Math.round(bar.width)} wide, not the screen's ${phone.width}`);
    for (const word of ['Home', 'Activity', 'Projects', 'Settings']) if (await page.getByRole('tab', { name: word, exact: true }).getByText(word, { exact: true }).count()) throw new Error(`the dock still writes "${word}" under its icon`);
    const icon = await page.getByRole('tab', { name: 'Home', exact: true }).locator('svg').first().boundingBox();
    if (!icon || icon.width < 26) throw new Error(`the dock's icons are ${icon ? Math.round(icon.width) : 0}px, not the larger size`);
  },
});
await shot('phone-activity', { ...phone, before: async (page) => { await dockTo(page, 'Activity'); await must(page, page.getByText('mentioned you'), 'the mention in Activity'); } });
await shot('phone-project-menu', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    const btn = page.getByRole('button', { name: 'PearDrive actions' }).first();
    const b = await btn.boundingBox();
    await btn.tap();
    await page.waitForTimeout(400);
    const first = page.getByRole('menuitem').first();
    const m = await first.boundingBox();
    if (!b || !m) throw new Error('missing: the project menu');
    // it hangs from the button (2026-11-28: it opened in the top-left corner, its first row under the status bar)
    const below = m.y >= b.y + b.height - 4 && m.y <= b.y + b.height + 30;
    const above = m.y < b.y; // flipped up when the list would run off the bottom
    if ((!below && !above) || m.x + m.width < b.x || m.y < 40) throw new Error(`the menu opened at ${Math.round(m.x)},${Math.round(m.y)}, away from its button at ${Math.round(b.x)},${Math.round(b.y)}`);
  },
});
await shot('phone-projects', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByRole('tab', { name: 'Anjou' }).tap();
    await page.waitForTimeout(400);
    if (await page.getByText('Family', { exact: true }).count()) throw new Error('the Anjou filter still shows Family');
    await must(page, page.getByText('PearDrive', { exact: true }), 'PearDrive under Anjou');
  },
});
await shot('phone-ask', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByText(/Reading the folder/).first().tap();
    await must(page, page.locator('[data-ask-state="open"]'), 'the agent\'s ask in the conversation');
    await must(page, page.getByText('Allow for this project'), 'the standing yes, named for the project');
    await must(page, page.getByText(/For this project: run npm commands/), 'what the standing yes would open');
  },
});
await shot('phone-bot', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByText(/Reading the folder/).first().tap();
    await page.getByRole('button', { name: 'Open rkeychat\'s profile' }).first().tap();
    await page.waitForTimeout(500);
    await must(page, page.getByText('Permissions'), 'the bot\'s permission section');
    await must(page, page.getByRole('radiogroup', { name: 'Provider' }), 'the provider control');
  },
});
await shot('phone-bot-auto', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByText(/Reading the folder/).first().tap();
    await page.getByRole('button', { name: 'Open rkeychat\'s profile' }).first().tap();
    await page.getByRole('radiogroup', { name: 'Permission mode' }).getByRole('radio', { name: 'Auto' }).tap();
    await page.getByText(/Now: no limit/).first().waitFor({ timeout: 4000 });
    await page.getByRole('textbox', { name: 'Auto turns' }).fill('5');
    await page.getByRole('button', { name: 'Set' }).last().tap();
    await page.getByText(/Now: 5 turns left/).first().waitFor({ timeout: 4000 });
    await must(page, page.getByText(/Now: 5 turns left/), 'the grant and what is left');
  },
});
await shot('phone-note-bubble', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByRole('button', { name: /^Start a debug note/ }).first().tap();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /^Stop the debug note/ }).first().tap();
    await page.locator('[data-sync-state="sending"]').waitFor({ timeout: 6000 }).catch(() => {});
    await must(page, page.locator('[data-sync-state="sending"]'), 'the sync bubble while the note goes to the Mac');
  },
});
await shot('phone-settings', { ...phone, before: async (page) => { await dockTo(page, 'Settings'); await must(page, page.getByText('Default projects folder'), 'the settings page'); } });
await shot('phone-conversation', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    await must(page, page.getByRole('button', { name: 'Back' }), 'a back control on the conversation page');
    if (await page.getByRole('tab', { name: 'Projects' }).count()) throw new Error('the dock is still showing over a conversation');
  },
});
// Guy's note 2026-11-30T13-50-18: tapping a code block copies the exact code (never a shortened or reformatted one),
// shows every line, and does not open the message's actions.
await shot('phone-code-copy', {
  ...phone,
  permissions: ['clipboard-read', 'clipboard-write'],
  before: async (page) => {
    const CMD = 'cd /Users/guy/Anjou/leaf-note && /opt/homebrew/bin/node ../_publishing/lessons/check.mjs leaf-note --platform ios';
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    const block = page.getByLabel('code. Tap to copy').first();
    await must(page, block, 'the code block as a tap-to-copy button');
    await block.scrollIntoViewIfNeeded();
    await must(page, page.getByText('leaf-note --platform ios'), 'the end of the long command on screen');
    await block.tap();
    await page.waitForTimeout(300);
    const got = await page.evaluate(() => navigator.clipboard.readText());
    if (got !== CMD) throw new Error(`a tapped code block copied ${JSON.stringify(got)}, not the exact command`);
    if (await page.getByRole('button', { name: 'React 👍' }).count()) throw new Error('tapping a code block opened the message actions'); // emoji-ok: the reaction button's name
  },
});
await shot('phone-project', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    await page.getByRole('tab', { name: 'Project settings' }).tap();
    await page.waitForTimeout(500);
    await must(page, page.locator('[data-project-settings]'), 'the project\'s settings');
    await tabJoinsPage(page, 'Project settings');
    await must(page, page.getByRole('button', { name: 'Back' }), 'the way back to the list, still in the header');
  },
});
await shot('phone-project-access', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    await page.getByRole('tab', { name: 'Project settings' }).tap();
    await page.waitForTimeout(500);
    await must(page, page.getByText('Access', { exact: true }), 'Access');
    await page.getByTestId('access-add').tap();
    await page.getByRole('textbox', { name: 'Folder' }).fill('~/Anjou/pearkit');
    await page.getByTestId('access-add-save').tap();
    await page.waitForTimeout(500);
    await must(page, page.getByText('~/Anjou/pearkit'), 'the added folder in the list');
    // one line each, agents first (Guy, 2026-12-13): the page fits the phone without scrolling, and has no Tasks
    for (const gone of ['Tasks', 'Seats', 'Folders this project can see']) if (await page.getByText(gone, { exact: true }).count()) throw new Error(`the settings still show "${gone}"`);
    await must(page, page.getByTestId('project-add-agent'), 'Add agent');
  },
});
await shot('phone-new-project', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByRole('button', { name: 'New', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'New project' }).tap();
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('From the phone');
    await page.waitForTimeout(400);
  },
});
// a project asked of another device: the "Waiting on macbook" row until the room answers (the mock answers in 3 s)
const askMacbook = async (page) => {
  await dockTo(page, 'Projects');
  await page.getByRole('button', { name: 'New', exact: true }).tap();
  await page.getByRole('menuitem', { name: 'New project' }).tap();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Leaf Note');
  await page.getByRole('button', { name: 'Create', exact: true }).tap();
  await page.waitForTimeout(700);
};
await shot('phone-waiting', {
  ...phone,
  before: async (page) => {
    await askMacbook(page);
    await must(page, page.getByText(/^Waiting on macbook/), 'the waiting row in Projects');
    await must(page, page.getByRole('button', { name: 'Stop waiting for Leaf Note' }), 'a way to stop waiting');
  },
});
await shot('phone-waiting-arrived', {
  ...phone,
  before: async (page) => {
    await askMacbook(page);
    await page.waitForTimeout(3500);
    if (await page.getByText(/^Waiting on macbook/).count()) throw new Error('the waiting row stayed after the room arrived');
    await must(page, page.getByText('Leaf Note').first(), 'the project that arrived');
  },
});
await shot('phone-profile', {
  ...phone,
  before: async (page) => {
    await page.getByRole('button', { name: /^rkeychat, / }).first().tap();
    await page.waitForTimeout(500);
    await must(page, page.getByText('Role in this project'), 'the bot profile from Online');
  },
});

// A finger sliding left on a row (the page's own touch events, as the phone sends them).
const centred = async (page, locator) => { await locator.evaluate((n) => n.scrollIntoView({ block: 'center' })); await page.waitForTimeout(250); return locator.boundingBox(); };
const slideLeft = async (page, locator, by = 150) => {
  const b = await centred(page, locator); // clear of the dock
  if (!b) throw new Error('missing: the row to slide');
  const cdp = await page.context().newCDPSession(page);
  const y = b.y + b.height / 2;
  const x0 = b.x + b.width - 40;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 - (by * i) / 6, y }] });
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(120);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(350);
};
await shot('phone-swipe-conversation', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await slideLeft(page, page.locator('[data-conversation="Redesign the share row"]'));
    await must(page, page.getByRole('button', { name: 'Delete', exact: true }), 'Delete behind a conversation slid to the left');
    await must(page, page.getByRole('button', { name: 'Archive', exact: true }), 'Archive behind a conversation slid to the left');
    // sliding no longer changes the organization: that is the tabs' job
    if (!(await page.getByText('Family', { exact: true }).count())) throw new Error('a slide on a row changed the organization (Family, outside Anjou, is gone)');
    if (!(await page.getByRole('tab', { name: 'Projects' }).count())) throw new Error('the slide opened the conversation');
  },
});
await shot('phone-swipe-delete', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await slideLeft(page, page.locator('[data-conversation="Redesign the share row"]'));
    await page.getByRole('button', { name: 'Delete', exact: true }).tap();
    await page.waitForTimeout(300);
    await must(page, page.getByText('Delete Redesign the share row?'), 'the question before deleting from a slide');
  },
});
await shot('phone-swipe-project', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await slideLeft(page, page.locator('[data-project="PearDrive"]'), 140);
    await must(page, page.getByRole('button', { name: 'Remove', exact: true }), 'Remove behind a project slid to the left');
    await must(page, page.getByRole('button', { name: 'More', exact: true }), 'More behind a project slid to the left');
  },
});
// "More" behind a slid row opens the row's own menu, at the row's ⋯ (it once opened in the middle of the screen).
await shot('phone-swipe-more', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await slideLeft(page, page.locator('[data-project="PearDrive"]'), 140);
    await page.getByRole('button', { name: 'More', exact: true }).tap();
    await page.waitForTimeout(450);
    await must(page, page.getByRole('menuitem', { name: 'Delete space for everyone…' }), "the project's menu from More");
    await hangsFrom(page, page.getByRole('button', { name: 'PearDrive actions' }), "the menu from a slid row's More");
  },
});
await shot('phone-conversation-hold', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    const b = await centred(page, page.locator('[data-conversation="Redesign the share row"]'));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 120, y: b.y + b.height / 2 }] });
    await page.waitForTimeout(600);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350);
    await must(page, page.getByRole('menuitem', { name: 'Delete' }), 'Delete after holding a conversation');
  },
});
// One of the owner's devices that does not hold the key (the phone): it proposes, the Mac approves.
await shot('phone-propose-delete', {
  ...phone,
  query: 'holder=0',
  before: async (page) => {
    await dockTo(page, 'Projects');
    await page.getByRole('button', { name: 'PearDrive actions' }).first().tap();
    await page.waitForTimeout(400);
    // the same words as on the key's device; the dialog says it goes to that device for approval
    await page.getByRole('menuitem', { name: 'Delete space for everyone…' }).tap();
    await page.waitForTimeout(400);
    await must(page, page.getByText(/sent to .* for approval/), 'the approval question');
    await page.getByRole('button', { name: 'Send for approval', exact: true }).tap();
    await page.waitForTimeout(500);
    await dockTo(page, 'Activity');
    await must(page, page.getByText(/^Waiting for .*deleting PearDrive/), 'the waiting line under Activity');
  },
});
await shot('phone-leave-space', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    // somebody else's space: one way out, and no deleting or proposing
    await page.getByRole('button', { name: 'Family actions' }).first().tap();
    await page.waitForTimeout(400);
    await must(page, page.getByRole('menuitem', { name: 'Leave this space' }), 'Leave this space, for a member');
    for (const no of ['Delete space for everyone…', 'Remove from this device']) if (await page.getByRole('menuitem', { name: no }).count()) throw new Error(`a member is offered "${no}"`);
    await page.getByRole('menuitem', { name: 'Leave this space' }).tap();
    await page.waitForTimeout(400);
    await must(page, page.getByText('Leave Family?'), 'the leave question');
  },
});

await browser.close();
if (errors.length) {
  console.log('\nProblems:');
  for (const e of errors) console.log(' -', e);
  process.exitCode = 1;
}
