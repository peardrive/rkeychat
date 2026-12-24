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
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-files.mjs       about a minute (before the fix: four, it waits out the refusals)
//   KEEP=1 …                           keep the devices' folders afterwards
//
//   phone   the account is made here; the files are dropped in here; its data folder moves (an install)
//   mac     signs in; brings the files down by itself
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, renameSync, rmSync, existsSync } from 'node:fs'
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
  const now = phone.move('data-after-the-install')
  check(!existsSync(was) && existsSync(now), 'the folder moved')
  await phone.up()
  check((await fileOf(phone, 'ScreenRecording.mp4'))?.local === true, 'the recording the phone shared is still on the phone')
  check((await fileOf(phone, 'IMG_7903.png'))?.local === true, 'and so is the picture it had fetched back')
  check(!!await until(() => phone.lines(/found again where the data folder is now/).length > 0, 20000), 'it says it found its files where the folder is now')
  await sleep(6000) // the look at what is missing runs a few seconds after the start
  check(phone.lines(/\[files\] fetching /).length === asked, 'and asked the network for neither')
  said(phone, /found again/, 2)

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
