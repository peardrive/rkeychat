// The proof that a file dropped into a conversation from the phone stays on the phone, reaches the computer by
// itself, and can be had back from the computer (docs/ROADMAP.md, "Files I dropped from my phone are not
// available"). Guy, 2026-12-24: "files and media I dropped FROM MY PHONE into the chat feed, aren't available when I
// come back to them. They are even trying to redownload the screenshot and video recording ... As if it's not on
// this phone when it obviously is ... it should also be automatically downloading to my Mac".
//
// What was wrong, both measured on his devices that day:
//   - a device that downloaded a file never kept its tree (pearcore), so it was listed as holding the file and
//     refused everyone who asked it ("tree is required", heard as "internal error"): the Mac had both files and
//     could not hand them back;
//   - the room's index of its files, and pearcore's records, name whole paths, and an iPhone's data folder has a new
//     path after every install: the phone no longer found the files it had shared itself.
//
// 0.3.30 repaired those records after each move. Since 2026-12-27 nothing kept names a whole path into the data
// folder (src/kept-path.js; Guy: "fix the iPhones moving folder ... I want to feel like this side of things has a
// nice box wrapped up on it finally"), so a move leaves nothing to repair: step 4 looks for the folder's place in
// every byte the phone keeps, before the move, and step 9 takes a phone from 0.3.30 to this version by an install.
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-files.mjs       about a minute (before the fix: four, it waits out the refusals)
//   KEEP=1 …                           keep the devices' folders afterwards
//   RKC_0330=<folder> …                step 9: a checkout of 0.3.30 (git archive b2d1003) with its node_modules,
//                                      the pearcore it names unpacked in it
//
//   phone   the account is made here; the files are dropped in here; its data folder moves (an install)
//   mac     signs in; brings the files down by itself
import { spawn, execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, readdirSync, copyFileSync, renameSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { randomBytes } from 'node:crypto'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-files-proof-'))
// this process opens no data folder of its own: named all the same
process.env.RKEYCHAT_DATA = join(HERE, 'nobody')
console.log(`practice devices in ${HERE}`)
const freePort = () => new Promise((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const T = Date.now(); const stamp = () => `${String(Math.round((Date.now() - T) / 1000)).padStart(4)}s `
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(stamp() + `${ok ? 'PASS' : 'FAIL'}  ${what}`) }
const note = (what) => console.log(stamp() + `      ${what}`)
const mask = (s) => String(s).replace(/pearcore:\/\/\S+/g, 'pearcore://…').replace(/[0-9a-zA-Z_-]{40,}/g, '…')
const lastLine = (s) => mask(String(s).trim().split('\n').pop())
const netPort = await freePort()
kids.push(spawn(process.execPath, [join(tree, 'scripts/practice-network.mjs'), String(netPort), String(process.pid)], { stdio: 'ignore' }))
await sleep(800)

async function device (name, human) {
  const dir = mkdtempSync(join(HERE, `dev-${name}-`))
  mkdirSync(join(dir, 'projects'))
  const port = await freePort()
  const env = { ...personEnv(process.env), RKEYCHAT_DATA: join(dir, 'data'), RKEYCHAT_BOOTSTRAP: `127.0.0.1:${netPort}`, RKEYCHAT_SIGN_IN_GRACE_MS: '20000' }
  mkdirSync(env.RKEYCHAT_DATA)
  // the code this device runs: this tree, or the version before (use), as a device is before and after an update
  let code = tree
  const use = (dir) => { code = dir }
  const cli = async (...args) => { try { const r = await run(process.execPath, [join(code, 'bin/rkeychat.js'), ...args], { env, cwd: code, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message)}` } }
  await cli('init', '--name', name, '--human', human, '--port', String(port))
  writeFileSync(join(env.RKEYCHAT_DATA, 'settings.json'), JSON.stringify({ workspace: join(dir, 'projects'), workspaceChosen: true }))
  const logFile = join(dir, 'daemon.log')
  const log = openSync(logFile, 'a')
  let d = null
  const http = async (method, path, payload, raw) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, raw
      ? { method, headers: { 'content-type': 'application/octet-stream' }, body: raw }
      : { method, headers: { 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined })
    const v = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(v.error || `${res.status}`)
    return v
  }
  const up = async () => {
    d = spawn(process.execPath, [join(code, 'bin/rkeychat.js'), 'start'], { env, cwd: code, stdio: ['ignore', log, log] }); kids.push(d)
    for (let i = 0; i < 120; i++) { try { await http('GET', '/api/rooms'); return true } catch { await sleep(250) } }
    return false
  }
  const down = async () => { const gone = new Promise((r) => d.once('exit', r)); d.kill('SIGTERM'); await gone }
  // the data folder under a new path, as an iPhone's is after an install: the same files, nothing else changed
  const move = (to) => { const now = join(dir, to); renameSync(env.RKEYCHAT_DATA, now); env.RKEYCHAT_DATA = now; return now }
  const start = (...args) => { const p = spawn(process.execPath, [join(code, 'bin/rkeychat.js'), ...args], { env, cwd: code, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); p.done = new Promise((r) => p.on('exit', (code) => r({ code }))); return p }
  const lines = (re) => readFileSync(logFile, 'utf8').split('\n').filter((l) => re.test(l))
  const rooms = async () => (await http('GET', '/api/rooms')).map((r) => r.name).sort()
  return { dir, get data () { return env.RKEYCHAT_DATA }, cli, http, name, up, down, move, start, lines, rooms, use }
}
const until = async (fn, ms = 45000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v } catch {} if (Date.now() > end) return null; await sleep(400) } }
const q = (room) => `?room=${encodeURIComponent(room)}`
const said = (dev, re, most = 8) => { for (const l of dev.lines(re).slice(-most)) console.log('        | ' + l.replace(/[0-9a-f]{16,}/g, '…').slice(0, 200)) }

async function signIn (host, box) {
  const login = box.start('login')
  const shown = await until(async () => { const v = await box.http('GET', '/api/login/show'); return v.status === 'waiting' ? v : null })
  if (!shown) return false
  await host.cli('device', 'add', shown.code)
  await until(async () => { const v = await box.http('GET', '/api/login/show'); return v.status === 'confirm' ? v : null })
  await box.cli('login', 'confirm')
  const ask = await until(async () => (await host.http('GET', '/api/login/pending')).asking[0])
  if (!ask) return false
  await host.cli('invitations', 'grant', ask.topic.slice(0, 12))
  const end = await Promise.race([login.done, sleep(90000).then(() => null)])
  return end?.code === 0
}

// What a device keeps, read from its disk.
const walk = (dir, out = []) => { for (const n of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, n.name); if (n.isDirectory()) walk(p, out); else if (n.isFile()) out.push(p) } return out }
/** The files under a device's data folder whose bytes hold `needle`. */
const holding = (data, needle) => walk(data).filter((p) => readFileSync(p).includes(needle)).map((p) => p.slice(data.length + 1))
/** Every place the rooms' indexes of their files name. */
const indexed = (data) => walk(join(data, 'rooms')).filter((p) => p.endsWith(join('files', 'index.json'))).flatMap((p) => Object.values(JSON.parse(readFileSync(p, 'utf8'))))
/** Every place pearcore's records name: the files, and where the ones still coming down will go. Read from a copy
 *  of the database (with what it has not folded in yet), so a device that runs is never disturbed. */
const recorded = (data) => walk(join(data, 'pearcore')).filter((p) => p.endsWith('.sqlite')).flatMap((db) => {
  const at = mkdtempSync(join(HERE, 'read-'))
  for (const end of ['', '-wal']) { try { copyFileSync(db + end, join(at, 'db.sqlite' + end)) } catch {} }
  const out = ['select file_path from file_registry', 'select final_destination from partial_download_record']
    .flatMap((q) => execFileSync('/usr/bin/sqlite3', [join(at, 'db.sqlite'), q], { encoding: 'utf8' }).split('\n').filter(Boolean))
  rmSync(at, { recursive: true, force: true })
  return out
})
const short = (list) => list.slice(0, 4).join(', ') + (list.length > 4 ? ` and ${list.length - 4} more` : '')

const fileOf = async (dev, name) => (await dev.http('GET', `/api/files${q('lab')}`)).find((f) => f.name === name)
const here = (dev, name, ms) => until(async () => (await fileOf(dev, name))?.local, ms)
/** Dropped into the conversation, as the app does it: the bytes go up, then the message that carries the file. */
async function drop (dev, name, bytes) {
  const att = await dev.http('POST', `/api/upload${q('lab')}&name=${encodeURIComponent(name)}`, null, bytes)
  await dev.http('POST', '/api/send', { room: 'lab', text: name, att: [att] })
  return att
}

try {
  console.log('\n— 1. the phone makes the account and a project; the mac signs in')
  const phone = await device('phone', 'alice')
  await phone.up()
  note(lastLine(await phone.cli('room', 'create', 'lab')))
  const mac = await device('mac', 'alice')
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab')), 'and holds "lab"')

  console.log('\n— 2. two files are dropped in on the phone; the mac brings them down by itself')
  const picture = await drop(phone, 'IMG_7903.png', randomBytes(738_931))
  const recording = await drop(phone, 'ScreenRecording.mp4', randomBytes(3_400_000))
  check((await fileOf(phone, 'IMG_7903.png'))?.local && (await fileOf(phone, 'ScreenRecording.mp4'))?.local, 'both are on the phone')
  check(!!await here(mac, 'IMG_7903.png', 90000) && !!await here(mac, 'ScreenRecording.mp4', 90000), 'both are on the mac, which nobody asked')
  check(!!await until(async () => (await fileOf(phone, 'IMG_7903.png'))?.providers >= 2), 'the phone sees two devices holding the picture')

  console.log('\n— 3. the phone takes the picture off and asks for it again: it comes from the mac')
  await phone.http('POST', '/api/files/remove', { room: 'lab', hash: picture.hash })
  check(!(await fileOf(phone, 'IMG_7903.png'))?.local, 'the picture is off the phone')
  const t = Date.now()
  const back = await phone.http('POST', '/api/fetch', { room: 'lab', hash: picture.hash }).then(() => true, (err) => String(err.message))
  check(back === true, back === true ? `the mac handed it back in ${Math.round((Date.now() - t) / 1000)} s` : `the mac handed it back (it did not: ${mask(back)})`)
  // as on 2026-12-24: the Mac was started again (an update) after it had fetched the files, and from then on it
  // was listed as holding them and refused the phone eight times for each
  await mac.down(); await mac.up()
  await phone.http('POST', '/api/files/remove', { room: 'lab', hash: picture.hash })
  const second = await until(() => phone.http('POST', '/api/fetch', { room: 'lab', hash: picture.hash }).then(() => true, () => false), 120000)
  check(second === true, 'and again after the mac was stopped and started')
  check(mac.lines(/tree is required/).length === 0, 'the mac refused nobody ("tree is required" is not in its log)')
  said(phone, /refused|nothing arrived|internal error/, 3)

  console.log('\n— 4. the phone is installed again: its data folder has a new path')
  const asked = phone.lines(/\[files\] fetching /).length
  await phone.down()
  const was = phone.data
  // before the move: what the phone keeps does not say where its data folder is
  const names = holding(was, was + '/')
  check(names.length === 0, names.length ? `no file the phone keeps names the place of its data folder (these do: ${short(names)})` : `no file the phone keeps names the place of its data folder (${walk(was).length} files read, every byte)`)
  const idx = indexed(was); const rec = recorded(was)
  check(idx.length >= 2 && idx.every((p) => p.startsWith('@data/')), `the room's index names the folder: ${idx.length} entries, all "@data/…"`)
  check(rec.length >= 2 && rec.every((p) => p.startsWith('@data/')), `and so do pearcore's records: ${rec.length}, all "@data/…"`)
  const now = phone.move('data-after-the-install')
  check(!existsSync(was) && existsSync(now), 'the folder moved')
  await phone.up()
  check((await fileOf(phone, 'ScreenRecording.mp4'))?.local === true, 'the recording the phone shared is still on the phone')
  check((await fileOf(phone, 'IMG_7903.png'))?.local === true, 'and so is the picture it had fetched back')
  await sleep(6000) // the look at what is missing runs a few seconds after the start
  check(phone.lines(/found again|now kept without a whole path/).length === 0, 'nothing had to be found again or rewritten: no record was touched')
  check(phone.lines(/\[files\] fetching /).length === asked, 'and it asked the network for neither')

  console.log('\n— 5. and the phone can still hand its file on: the mac takes the recording off and asks for it')
  await mac.http('POST', '/api/files/remove', { room: 'lab', hash: recording.hash })
  const again = await mac.http('POST', '/api/fetch', { room: 'lab', hash: recording.hash }).then(() => true, (err) => String(err.message))
  check(again === true, again === true ? 'the phone handed it to the mac from its new folder' : `the phone handed it to the mac (it did not: ${mask(again)})`)
  said(mac, /refused|nothing arrived|not accessible/, 3)

  console.log('\n— 6. a file shared a second time under the same name, with other bytes (an agent\'s picture, made again)')
  const made = join(mac.dir, 'projects', 'acts.png')
  const share = async (bytes) => { writeFileSync(made, bytes); const att = await mac.http('POST', '/api/share', { room: 'lab', path: made }); await mac.http('POST', '/api/send', { room: 'lab', text: 'acts', att: [att] }); return att }
  const hereBy = (dev, hash, ms = 45000) => until(async () => (await dev.http('GET', `/api/files${q('lab')}`)).find((x) => x.hash === hash)?.local, ms)
  const first = await share(randomBytes(338_632))
  check(!!await hereBy(phone, first.hash), 'the first one comes down on the phone by itself')
  await sleep(1500)
  const next = await share(randomBytes(392_586))
  check(next.hash !== first.hash && next.name === first.name && next.path !== first.path, 'the second has the same name, other bytes and a path of its own')
  check(!!await hereBy(phone, next.hash, 120000), 'the second one comes down on the phone by itself')
  check(!!await hereBy(phone, first.hash, 1000), 'and the first is still there')
  said(phone, /acts\.png/, 6)

  // What the devices held on 2026-12-24: two versions shared at one path by the version before. RKC_BEFORE names a
  // checkout of that version with its node_modules (git archive 118472a, the pearcore it names unpacked in it).
  const before = process.env.RKC_BEFORE
  if (!before) note('7. two versions shared by the version before, then the update: left out (RKC_BEFORE names no checkout of it)')
  else {
    console.log('\n— 7. the same done by the version before; then both devices are updated')
    await phone.down(); await mac.down()
    phone.use(before); mac.use(before)
    check(await mac.up() && await phone.up(), 'both devices run the version before')
    const made7 = join(mac.dir, 'projects', 'plan.png')
    const share7 = async (bytes) => { writeFileSync(made7, bytes); const att = await mac.http('POST', '/api/share', { room: 'lab', path: made7 }); await mac.http('POST', '/api/send', { room: 'lab', text: 'plan', att: [att] }); return att }
    const one = await share7(randomBytes(338_632))
    check(!!await hereBy(phone, one.hash), 'the first one comes down on the phone')
    await sleep(1500)
    const two = await share7(randomBytes(392_586))
    check(two.path === one.path && two.hash !== one.hash, 'the second is at the same path, with other bytes')
    check(!await hereBy(phone, two.hash, 20000), 'and the phone does not get it (what Guy saw)')
    await phone.down(); await mac.down()
    phone.use(tree); mac.use(tree)
    check(await mac.up() && await phone.up(), 'both devices run this version')
    check(!!await hereBy(phone, two.hash, 240000), 'the second one comes down on the phone by itself')
    check(mac.lines(/offered at a path of their own/).length > 0, 'the mac offered each version at a path of its own')
    // a device that has neither (they are taken off the phone) can have both: only one of them is listed at the old path
    for (const a of [one, two]) await phone.http('POST', '/api/files/remove', { room: 'lab', hash: a.hash })
    check(!(await hereBy(phone, one.hash, 1000)) && !(await hereBy(phone, two.hash, 1000)), 'both taken off the phone')
    const back = await Promise.allSettled([one, two].map((a) => phone.http('POST', '/api/fetch', { room: 'lab', hash: a.hash })))
    check(back.every((b) => b.status === 'fulfilled'), `asked for again, both come back${back.map((b) => b.reason ? ` (${b.reason.message})` : '').join('')}`)
    said(phone, /plan\.png/, 10)
    said(mac, /plan\.png|path of their own/, 6)

    // the devices are never updated in the same minute: this version beside the one before, each way
    console.log('\n— 8. the phone updated, the mac not yet')
    await mac.down(); mac.use(before)
    check(await mac.up(), 'the mac runs the version before again')
    const lone = join(mac.dir, 'projects', 'report.pdf')
    writeFileSync(lone, randomBytes(210_000))
    const sent = await mac.http('POST', '/api/share', { room: 'lab', path: lone })
    await mac.http('POST', '/api/send', { room: 'lab', text: 'report', att: [sent] })
    check(!!await hereBy(phone, sent.hash, 120000), 'a file the mac shares comes down on the phone')
    const up = await drop(phone, 'IMG_8001.png', randomBytes(180_000))
    check(!!await hereBy(mac, up.hash, 120000), 'and a file dropped in on the phone comes down on the mac')
  }
  // What Guy's devices go through: they hold what 0.3.30 wrote (whole paths), and the version with the rule reaches
  // the iPhone by an install, so the new code and the new folder arrive in the same start.
  const v0330 = process.env.RKC_0330
  if (!v0330) note('9. from 0.3.30 to this version by an install: left out (RKC_0330 names no checkout of it)')
  else {
    console.log('\n— 9. a step back to 0.3.30; then this version arrives on the phone by an install')
    await phone.down(); await mac.down()
    phone.use(v0330); mac.use(v0330)
    check(await mac.up() && await phone.up(), 'both devices run 0.3.30, on what this version kept')
    check((await fileOf(phone, 'ScreenRecording.mp4'))?.local === true, '0.3.30 still finds the recording on the phone (a step back loses nothing)')
    // 0.3.30 reads "@data/…" as a path that leads nowhere and finds the file by the room's folder, its own repair
    await mac.http('POST', '/api/files/remove', { room: 'lab', hash: recording.hash })
    const back = await until(() => mac.http('POST', '/api/fetch', { room: 'lab', hash: recording.hash }).then(() => true, () => false), 120000)
    check(back === true, 'and under 0.3.30 the phone hands it to the mac: its records were found again by the version before')
    said(phone, /found again/, 1)
    const old = await drop(phone, 'IMG_7967.jpeg', randomBytes(412_000))
    check(!!await hereBy(mac, old.hash, 120000), 'a picture dropped in on the phone under 0.3.30 comes down on the mac')
    await phone.down(); await mac.down()
    const whole = [...indexed(phone.data), ...recorded(phone.data)].filter((p) => p.startsWith(phone.data + '/')).length
    check(whole > 0, `0.3.30 wrote whole paths again: ${whole} of them name the data folder's place`)
    const was9 = phone.data
    const asked9 = phone.lines(/\[files\] fetching /).length
    phone.move('data-after-the-update')
    phone.use(tree); mac.use(tree)
    check(await mac.up() && await phone.up(), 'this version on both; on the phone its folder moved in the same start')
    check((await fileOf(phone, 'IMG_7967.jpeg'))?.local === true && (await fileOf(phone, 'ScreenRecording.mp4'))?.local === true, 'the picture and the recording are on the phone')
    check(phone.lines(/now kept without a whole path, \d+ of them found again/).length > 0, 'pearcore says it found its records\' files where the folder is now')
    check(mac.lines(/now kept without a whole path/).length > 0, 'the mac, which did not move, put its records in the kept form')
    said(phone, /now kept without a whole path/, 1); said(mac, /now kept without a whole path/, 1)
    await sleep(6000)
    check(phone.lines(/\[files\] fetching /).length === asked9, 'the phone asked the network for nothing')
    for (const [dev, at] of [[phone, was9], [mac, mac.data]]) {
      const whole = (p) => p.startsWith(at + '/') || p.startsWith(dev.data + '/')
      // the room reads its index when it first looks at its files, a few seconds after the start
      await until(() => indexed(dev.data).filter(whole).length === 0, 30000)
      const idx = indexed(dev.data).filter(whole); const rec = recorded(dev.data).filter(whole)
      check(!idx.length && !rec.length, idx.length || rec.length ? `${dev.name}: no record names the data folder's place (${idx.length} in the room's index and ${rec.length} of pearcore's still do)` : `${dev.name}: no record names the data folder's place any more`)
    }
    await mac.http('POST', '/api/files/remove', { room: 'lab', hash: old.hash })
    const handed = await until(() => mac.http('POST', '/api/fetch', { room: 'lab', hash: old.hash }).then(() => true, () => false), 120000)
    check(handed === true, 'and the phone hands the picture to the mac from its new folder')
    said(mac, /refused|nothing arrived|not accessible/, 3)
  }
  const loud = [phone, mac].flatMap((d) => d.lines(/uncaught exception/))
  check(loud.length === 0, `neither device logged an exception nobody caught${loud.length ? `: ${mask(loud[0]).slice(0, 160)}` : ''}`)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
