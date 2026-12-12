#!/usr/bin/env node
/**
 * Publish this version to the update channel: one signed record beside every installer of it in the deliveries
 * folder, the folder registered in the channel Space, the deliveries check passed (~/Anjou/_deliveries/AGENTS.md).
 *
 *   npm run release                          every installer of package.json's version in
 *                                            ~/Anjou/_deliveries/rkeychat-desktop/ (mac zip + dmg, linux AppImage + deb)
 *   npm run release -- --notes "what changed"
 *   npm run release -- --folder ~/Anjou/_deliveries/rkeychat-mobile --app rkeychat-mobile   (the phone's folder)
 *   npm run release -- --dry                  show what would be written, write nothing
 *   npm run release -- --version 0.3.3 --build 2026-11-25.3 --commit 9eb8e0b   an earlier version's late artifacts
 *
 *   npm run release -- --key /path/to/rkeychat-release-backup.pem   sign with the backup key (the first one is lost)
 *
 * The records are signed here, with the release key: a key of its own in the company keys folder
 * (~/Anjou/_keys/rkeychat-release.pem, made by `node scripts/release-key.mjs make`), opened by its path and never
 * printed. No device's key and no account's key signs a release, and the running app never sees this one
 * (Guy, 2026-12-12). A key the copies do not accept (src/release-channel.js) is refused before anything is written.
 *
 * The running rKeyChat on this Mac only carries the files: POST /api/updates/publish finds the channel's Space,
 * remembers the folder and registers its files. Run this after the Mac build (`npm run ship`) and again after the
 * Linux artifacts were downloaded from the tag run: a record already there for the same bytes is kept, a file
 * already in the Space is left. The old CURRENT.json (check-updates.mjs on the agent boxes) is still written until
 * those boxes read records.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const flag = (name) => args.includes(`--${name}`);

const { loadConfig } = await import(path.join(ROOT, 'src', 'config.js'));
const { parseInstallerName, recordProblem, signRelease } = await import('pearkit/updates');
const { loadKey, KEY_FILE } = await import('./release-key.mjs');
const { RELEASE_KEYS, CHANNEL_LINK } = await import(path.join(ROOT, 'src', 'release-channel.js'));
const check = path.join(os.homedir(), 'Anjou', '_deliveries', 'check.mjs');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const APP = opt('app') || 'rkeychat-desktop';
const CHANNEL = 'release';
const version = opt('version') || (APP === 'rkeychat-desktop' ? pkg.version : null);
if (!version) { console.error('--version is needed with --app'); process.exit(2); }
const folder = path.resolve(opt('folder') || path.join(os.homedir(), 'Anjou', '_deliveries', APP));
let buildInfo = {};
try { buildInfo = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'build.json'), 'utf8')); } catch { /* a source tree: the record's build is made below */ }
// --build and --commit: a release of a version other than the tree's (its Linux artifacts arriving after the next bump)
const commit = opt('commit') || (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim(); } catch { return ''; } })();
const notes = opt('notes') || '';

const names = fs.existsSync(folder) ? fs.readdirSync(folder).filter((n) => !n.endsWith('.release.json') && parseInstallerName(n)?.app === APP && parseInstallerName(n).version === version) : [];
if (!names.length) { console.error(`no installers of ${APP} ${version} in ${folder} (named <app>-<version>-<os>-<arch>.<ext>)`); process.exit(2); }
for (const n of names) console.log(`  ${n}  ${(fs.statSync(path.join(folder, n)).size / 1048576).toFixed(1)} MB`);

// the build counter: the ship's, else the next for today among the records already in the folder
const today = new Date().toISOString().slice(0, 10);
const build = opt('build') || buildInfo.build || (() => {
  const seqs = fs.readdirSync(folder).filter((n) => n.endsWith('.release.json')).map((n) => { try { return JSON.parse(fs.readFileSync(path.join(folder, n), 'utf8')).build; } catch { return ''; } }).filter((b) => String(b).startsWith(today)).map((b) => Number(String(b).split('.').pop()) || 0);
  return `${today}.${Math.max(0, ...seqs) + 1}`;
})();
console.log(`${APP} ${version} (build ${build})${commit ? ` @ ${commit}` : ''} → ${folder}`);

const port = loadConfig()?.port ?? 4455;
const base = `http://127.0.0.1:${port}`;
async function api(method, p, body) {
  const res = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10 * 60_000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}
// The desktop channel goes out through the rKeyChat running here (it holds the Space, not the key): looked for
// before anything is signed, so a release is never left half made.
if (APP === 'rkeychat-desktop' && !flag('dry')) {
  try { await fetch(base + '/api/rooms', { signal: AbortSignal.timeout(1500) }); } catch { console.error(`rKeyChat is not running on ${base}: open the app (or rkeychat start --background); the channel's Space is in its database`); process.exit(3); }
}

// The release key, by its path. The copies out accept two keys (src/release-channel.js); any other is refused here.
const keyFile = path.resolve(opt('key') || process.env.RKEYCHAT_RELEASE_KEY || KEY_FILE);
let key = null;
if (!flag('dry')) {
  if (!RELEASE_KEYS.length) { console.error('REFUSED: src/release-channel.js names no release key yet. Make it first: node scripts/release-key.mjs make'); process.exit(5); }
  try { key = loadKey(keyFile); } catch (err) { console.error(`REFUSED: ${err.message}. The release key is made once with: node scripts/release-key.mjs make   (the backup: --key /where/it/is)`); process.exit(5); }
  if (!RELEASE_KEYS.includes(key.publisher)) { console.error(`REFUSED: the key at ${keyFile} (${key.publisher.slice(0, 20)}…) is not one the copies accept (src/release-channel.js). A record signed with it would be dropped by every copy.`); process.exit(5); }
  if (APP === 'rkeychat-desktop' && !CHANNEL_LINK) { console.error('REFUSED: src/release-channel.js names no channel yet. Make its Space first: node scripts/release-key.mjs channel, then ship that version.'); process.exit(5); }
}

// 1. one signed record beside every installer of this version
let written = 0;
for (const n of names) {
  const abs = path.join(folder, n), recFile = `${abs}.release.json`;
  const p = parseInstallerName(n);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  // a record of the same bytes is kept when a key the copies accept signed it; one signed by a key that ended is made again
  try { const old = JSON.parse(fs.readFileSync(recFile, 'utf8')); if (old.sha256 === sha256 && (flag('dry') || RELEASE_KEYS.includes(old.publisher))) { console.log(`record  ${n}  (already there)`); continue; } } catch { /* none yet */ }
  const record = { app: APP, channel: CHANNEL, version, build, commit, os: p.os, arch: p.arch, ext: p.ext, file: n, size: fs.statSync(abs).size, sha256, notes, publishedAt: new Date().toISOString() };
  if (flag('dry')) { console.log(`would write ${path.basename(recFile)}:`, JSON.stringify(record)); continue; }
  const signed = await signRelease(record, key.sign, key.publisher);
  const problem = recordProblem(signed);
  if (problem) { console.error(`REFUSED: ${n}: ${problem}`); process.exit(4); }
  fs.writeFileSync(recFile, JSON.stringify(signed, null, 2) + '\n');
  written++;
  console.log(`record  ${n}  signed by ${signed.publisher.slice(0, 20)}…`);
}
if (flag('dry')) process.exit(0);

// 2. the folder in the channel Space (made on the first run), its link and publisher for the Updates block
if (APP === 'rkeychat-desktop') {
  const r = await api('POST', '/api/updates/publish', { folder });
  console.log(`channel Space ${String(r.topic || '').slice(0, 12)}… · ${r.registered.length} file(s) registered · ${r.peers} peer(s) connected`);
  console.log(`  link       ${String(r.link).slice(0, 28)}…`);
  console.log(`  signed by  ${key.publisher}`);
  // The Space published to must be the one this version of the source names: that is the address in every copy
  // of this version. Another one means this Mac does not hold the channel's Space (it was made on another device,
  // or this device started again): the records went where no copy looks.
  if (r.link !== CHANNEL_LINK) {
    console.error('REFUSED: the channel Space on this Mac is not the one in src/release-channel.js, which every copy of this version reads. No copy will see this release.');
    process.exit(6);
  }
  // The link of the Space just published to must be the one the folder's CHANNEL.json has held since the channel was
  // made: that is the link baked into every copy. A different one means the records went where no copy looks
  // (2026-12-08: the Space had been lost and made again under a new link, and every release said "0 peers").
  let known = null;
  try { known = JSON.parse(fs.readFileSync(path.join(folder, 'CHANNEL.json'), 'utf8')).space; } catch {}
  if (known && known !== r.link) {
    console.error('REFUSED: the channel Space published to is not the one in CHANNEL.json, which every copy reads. No copy will see this release. (src/updates.js channelSpace)');
    process.exit(6);
  }
  if (!r.peers) console.log('  NOTE: no other device is on the channel right now. Nobody has taken these records yet; they are offered only while rKeyChat runs on this Mac. The release is proven when a computer that is not this one shows "Update to ' + version + '".');
}

// 3. the deliveries check: a failure stops the release
const chk = spawnSync(process.execPath, [check], { encoding: 'utf8' });
process.stdout.write(chk.stdout || ''); process.stderr.write(chk.stderr || '');
if (chk.status !== 0) { console.error('the deliveries check failed (above): fix it before telling anyone about this release'); process.exit(7); }

// 4. the older "which version is current" manifest the agent boxes still read (CURRENT.json; goes when they read records)
const legacy = path.join(os.homedir(), 'Anjou', '_deliveries', 'publish.mjs');
if (APP === 'rkeychat-desktop' && fs.existsSync(legacy)) {
  for (const n of names.filter((x) => /\.(zip|AppImage)$/.test(x))) spawnSync(process.execPath, [legacy, 'rkeychat', version, `${path.basename(folder)}/${n}`], { stdio: 'inherit' });
}
console.log(`${written} record(s) written; every device on the channel sees ${version} as it syncs`);
