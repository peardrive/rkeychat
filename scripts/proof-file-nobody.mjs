// The proof that a file nobody can give says so, and that a device which finds the same bytes again offers them
// (docs/ROADMAP.md, "Two downloads of one file", piece 2). Guy, 2026-12-30: "There's a ton from "Claude-studio" that
// still aren't responding or available on mobile", and "Yes build both".
//
// What was wrong: twelve files of one project were on no device (shared in place, before 2026-12-09, by a device
// whose key is gone), and each said "Not downloaded", was asked for at every touch and failed with "nobody online
// has this file right now", as if waiting would help. And the list of who holds a file was only what the devices
// heard since this start had said, so a file whose device was off looked the same as a file nobody has.
//
// Three practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a
// temporary folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-file-nobody.mjs   about a minute
//   KEEP=1 …                             keep the devices' folders afterwards
//
//   phone   the account is made here; the files are posted here; it takes one of them off itself
//   mac     brings nothing down by itself (downloads: touch), so it is the one that has to say where a file stands;
//           later the project is given a folder here, in which the lost file lies
//   box     a third device that is off while all this happens, as the Mac mini was
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { randomBytes, createHash } from 'node:crypto'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = process.env.BEFORE || new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-file-nobody-proof-'))
// this process opens no data folder of its own: named all the same
process.env.RKEYCHAT_DATA = join(HERE, 'nobody')
console.log(`practice devices in ${HERE}${process.env.BEFORE ? `, running ${tree}` : ''}`)
const freePort = () => new Promise((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const T = Date.now(); const stamp = () => `${String(Math.round((Date.now() - T) / 1000)).padStart(4)}s `
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(stamp() + `${ok ? 'PASS' : 'FAIL'}  ${what}`) }
const note = (what) => console.log(stamp() + `      ${what}`)
const mask = (s) => String(s).replace(/pearcore:\/\/\S+/g, 'pearcore://…').replace(/[0-9a-zA-Z_-]{40,}/g, '…')
const netPort = await freePort()
kids.push(spawn(process.execPath, [join(new URL('..', import.meta.url).pathname, 'scripts/practice-network.mjs'), String(netPort), String(process.pid)], { stdio: 'ignore' }))
await sleep(800)

const SETTLE = 8000 // a device's word is in after this long (three minutes, in the app)
async function device (name, human, settings = {}) {
  const dir = mkdtempSync(join(HERE, `dev-${name}-`))
  mkdirSync(join(dir, 'projects'))
  const port = await freePort()
  const env = { ...personEnv(process.env), RKEYCHAT_DATA: join(dir, 'data'), RKEYCHAT_BOOTSTRAP: `127.0.0.1:${netPort}`, RKEYCHAT_SIGN_IN_GRACE_MS: '20000', RKEYCHAT_HOLDERS_SETTLE_MS: String(SETTLE), RKEYCHAT_HOLDERS_EVERY_MS: '4000' }
  mkdirSync(env.RKEYCHAT_DATA)
  const cli = async (...args) => { try { const r = await run(process.execPath, [join(tree, 'bin/rkeychat.js'), ...args], { env, cwd: tree, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message).trim().split('\n').pop()}` } }
  await cli('init', '--name', name, '--human', human, '--port', String(port))
  writeFileSync(join(env.RKEYCHAT_DATA, 'settings.json'), JSON.stringify({ workspace: join(dir, 'projects'), workspaceChosen: true, ...settings }))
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
    d = spawn(process.execPath, [join(tree, 'bin/rkeychat.js'), 'start'], { env, cwd: tree, stdio: ['ignore', log, log] }); kids.push(d)
    for (let i = 0; i < 120; i++) { try { await http('GET', '/api/rooms'); return true } catch { await sleep(250) } }
    return false
  }
  // the device stops hearing, as one does that is busy or asleep with its connections still open; and is cut off
  // without a goodbye, as one is whose app was closed while it stood still
  const freeze = () => d.kill('SIGSTOP')
  const cut = async () => { const gone = new Promise((r) => d.once('exit', r)); d.kill('SIGKILL'); await gone }
  const start = (...args) => { const p = spawn(process.execPath, [join(tree, 'bin/rkeychat.js'), ...args], { env, cwd: tree, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); p.done = new Promise((r) => p.on('exit', (code) => r({ code }))); return p }
  const lines = (re) => readFileSync(logFile, 'utf8').split('\n').filter((l) => re.test(l))
  const rooms = async () => (await http('GET', '/api/rooms')).map((r) => r.name).sort()
  return { dir, cli, http, name, up, freeze, cut, start, lines, rooms, base: `http://127.0.0.1:${port}` }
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

const q2 = (room) => `?room=${encodeURIComponent(room)}`
const fileOf = async (dev, name) => (await dev.http('GET', `/api/files${q2('lab')}`)).find((f) => f.name === name)
const stands = (dev, name, state, ms = 60000) => until(async () => { const f = await fileOf(dev, name); return (f?.held?.state ?? (f?.local ? 'here' : 'held')) === state ? f : null }, ms)
const names = (f) => (f?.held?.devices ?? []).map((d) => d.name).sort().join(', ')
async function drop (dev, name, bytes) {
  const att = await dev.http('POST', `/api/upload${q2('lab')}&name=${encodeURIComponent(name)}`, null, bytes)
  await dev.http('POST', '/api/send', { room: 'lab', text: name, att: [att] })
  return att
}
const fetchIt = async (dev, att) => { const t = Date.now(); try { await dev.http('POST', '/api/fetch', { room: 'lab', hash: att.hash }); return { ok: true, ms: Date.now() - t } } catch (err) { return { ok: false, ms: Date.now() - t, why: String(err.message) } } }

try {
  console.log('\n— 1. the phone makes the account and a project; the mac and the box sign in')
  const phone = await device('phone', 'alice')
  await phone.up()
  await phone.cli('room', 'create', 'lab')
  const touch = { downloads: { mode: 'touch' } } // nothing comes down by itself: the mac has to say where a file is
  const mac = await device('mac', 'alice', touch)
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  const box = await device('box', 'alice', touch)
  await box.up()
  check(await signIn(phone, box), 'the box is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab') && (await box.rooms()).includes('lab')), 'and both hold "lab"')

  console.log('\n— 2. the box is switched off; two files are posted on the phone')
  await box.cut()
  const film = randomBytes(2 * 1024 * 1024); const plan = randomBytes(180_000)
  const sum = createHash('sha256').update(plan).digest('hex')
  const attFilm = await drop(phone, 'film.bin', film)
  const attPlan = await drop(phone, 'plan.md', plan)
  const seen = await until(async () => { const a = await fileOf(mac, 'film.bin'); const b = await fileOf(mac, 'plan.md'); return a?.providers && b?.providers ? [a, b] : null })
  check(!!seen, 'the mac lists both, each held by a device that is on')
  check(!!seen && seen.every((f) => !f.local && !f.held), 'neither is on the mac (its downloads wait for a touch), and neither says anything is wrong')

  console.log('\n— 3. the phone is switched off: the files say whose they are, and still do after the mac starts again')
  await phone.cut()
  const off = await stands(mac, 'film.bin', 'off', 90000)
  check(!!off && names(off) === 'phone', off ? `film.bin: on ${names(off)}, which is off` : `film.bin says its device is off (it says: ${JSON.stringify((await fileOf(mac, 'film.bin'))?.held ?? null)})`)
  await mac.cut(); await mac.up()
  const still = await stands(mac, 'film.bin', 'off', 30000)
  check(!!still && names(still) === 'phone', 'after the mac starts again, with nobody to ask: still "on phone, which is off" (it was kept)')
  const asked = await fetchIt(mac, attFilm)
  check(!asked.ok && /is off \(phone\)/.test(asked.why), `asked for, it answers: ${asked.why}`)

  console.log('\n— 4. the phone is back and takes plan.md off itself: the mac cannot say "nobody" while the box was not heard')
  await phone.up()
  check(!!await until(async () => { const f = await fileOf(mac, 'plan.md'); return f && !f.held && f.providers ? f : null }, 60000), 'the phone is back: plan.md is held by a device that is on')
  await phone.http('POST', '/api/files/remove', { room: 'lab', hash: attPlan.hash })
  // the phone held it, is on and no longer lists it: until its word is in, it is named too, and it is never "off"
  const unknown = await until(async () => { const f = await fileOf(mac, 'plan.md'); return f?.held?.state === 'unknown' && names(f) === 'box' ? f : null }, 90000)
  check(!!unknown && names(unknown) === 'box', unknown ? `plan.md: no device that is on has it; not heard from: ${names(unknown)}` : `plan.md says a device was not heard from (it says: ${JSON.stringify((await fileOf(mac, 'plan.md'))?.held ?? null)})`)
  const film2 = await fileOf(mac, 'film.bin')
  check(!!film2 && !film2.held && film2.providers > 0, 'film.bin, which the phone still holds, says nothing is wrong')

  console.log('\n— 5. the box is switched on and has none: no device holds plan.md any more')
  await box.up()
  const nobody = await stands(mac, 'plan.md', 'nobody', 120000)
  check(!!nobody, nobody ? 'plan.md: no device holds this file any more' : `plan.md says no device holds it (it says: ${JSON.stringify((await fileOf(mac, 'plan.md'))?.held ?? null)})`)
  check(nobody?.by === 'alice' && nobody?.ts > 0, 'and it still says who shared it and when')
  const gone = await fetchIt(mac, attPlan)
  check(!gone.ok && /no device holds this file any more/.test(gone.why) && gone.ms < 5000, `asked for, it answers at once (${gone.ms} ms): ${gone.why}`)
  check(!!await stands(phone, 'plan.md', 'nobody', 60000), 'the phone, which took it off itself, says the same')

  console.log('\n— 6. the project is given a folder on the mac in which the file lies: the mac finds it and offers it')
  const folder = join(mac.dir, 'projects', 'lab-work')
  mkdirSync(join(folder, 'docs', 'old'), { recursive: true })
  const other = Buffer.from(plan); other[100] ^= 0xff
  writeFileSync(join(folder, 'plan.md'), other) // the same name and size, edited since: not the file
  writeFileSync(join(folder, 'docs', 'old', 'plan.md'), plan)
  await mac.http('POST', '/api/rooms/folder', { room: 'lab', folder })
  const found = await stands(mac, 'plan.md', 'here', 60000)
  check(!!found, 'plan.md is on the mac again')
  said(mac, /\[files\] plan\.md/, 4)
  check(mac.lines(/plan\.md: no device held it, found again in the project's folder \(docs\/old\/plan\.md\)/).length === 1, 'found at docs/old/plan.md, not the edited file of the same name and size at the top')
  const back = await until(async () => { const f = await fileOf(phone, 'plan.md'); return f && !f.held && f.providers > 0 ? f : null }, 60000)
  check(!!back, 'the phone sees that a device holds it again')
  const got = await fetchIt(phone, attPlan)
  check(got.ok, got.ok ? `a touch on the phone brings it down (${got.ms} ms)` : `a touch on the phone brings it down (it does not: ${got.why})`)
  const bytes = await fetch(`${phone.base}/api/file/${attPlan.hash}/plan.md${q2('lab')}`).then(async (r) => r.ok ? createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex') : `status ${r.status}`)
  check(bytes === sum, bytes === sum ? 'and every byte of it is as it was posted' : `and every byte of it is as it was posted (it is not: ${String(bytes).slice(0, 16)})`)
  for (const d of [phone, mac, box]) { const loud = d.lines(/uncaught exception/); check(loud.length === 0, `the ${d.name} logged no exception nobody caught${loud.length ? `: ${mask(loud[0]).slice(0, 160)}` : ''}`) }
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGCONT') } catch {} try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
