// Screenshots of the mock app (npm run dev:mock on :5180) at desktop and phone sizes → app/screens/.
// Each shot also exercises a flow and throws when something expected is missing. Usage: node scripts/screens.mjs [baseUrl]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://127.0.0.1:5180/app/';
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screens');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const errors = [];

async function shot(name, { width, height, scheme = 'dark', before, mobile = false, permissions = [] }) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, permissions });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: console ${m.text().slice(0, 200)}`); });
  await page.goto(base, { waitUntil: 'networkidle' });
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

const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844, mobile: true };

await shot('desktop-home', { ...desktop, before: async (page) => { await must(page, page.getByText('Needs you'), 'the Home blocks in the sidebar'); await must(page, page.getByText('wants to log in'), 'the approval in Needs you'); } });
await shot('desktop-activity', { ...desktop, before: async (page) => { await page.getByRole('radio', { name: 'Activity' }).click(); await page.waitForTimeout(400); await must(page, page.getByText('mentioned you'), 'the mention in Activity'); } });
await shot('desktop-dark', { ...desktop, before: openRedesign });
await shot('desktop-light', { ...desktop, scheme: 'light', before: openRedesign });
await shot('desktop-message-actions', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await page.getByRole('button', { name: /Actions$/ }).last().click();
    await page.waitForTimeout(300);
    await must(page, page.getByRole('button', { name: 'React 👍' }), 'the emoji row on a tapped message'); // emoji-ok: a reaction
  },
});
await shot('desktop-files', {
  ...desktop,
  before: async (page) => {
    await openRedesign(page);
    await page.getByRole('button', { name: 'Files' }).first().click();
    await page.waitForTimeout(600);
    await must(page, page.getByText('share-row.png'), 'a file in the files list');
  },
});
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

const dockTo = async (page, name) => { await page.getByRole('tab', { name }).tap(); await page.waitForTimeout(600); };
await shot('phone-home', { ...phone, before: async (page) => { await must(page, page.getByText('Needs you'), 'the Needs-you block'); await must(page, page.getByText('wants to log in'), 'the approval in Needs you'); await must(page, page.getByRole('tab', { name: 'Projects' }), 'the dock'); } });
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
    await page.getByRole('button', { name: 'Project' }).first().tap();
    await page.waitForTimeout(500);
    await must(page, page.getByRole('button', { name: 'Back' }), 'a back control on the project sheet');
  },
});
await shot('phone-project-access', {
  ...phone,
  before: async (page) => {
    await dockTo(page, 'Projects');
    await openRedesign(page, true);
    await page.getByRole('button', { name: 'Project' }).first().tap();
    await page.waitForTimeout(500);
    await must(page, page.getByText('Folders this project can see'), 'the folder list');
    await page.getByRole('textbox', { name: 'Folder to add' }).fill('~/Anjou/pearkit');
    await page.getByRole('button', { name: 'Add', exact: true }).tap();
    await page.waitForTimeout(500);
    await must(page, page.getByText('~/Anjou/pearkit'), 'the added folder in the list');
    await page.getByText('Folders this project can see').scrollIntoViewIfNeeded();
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

await browser.close();
if (errors.length) {
  console.log('\nProblems:');
  for (const e of errors) console.log(' -', e);
  process.exitCode = 1;
}
