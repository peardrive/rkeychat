// The proof that a file of one project can be shared into another (docs/ROADMAP.md, "A file from one space into
// another"). Guy, 2026-12-25: "I can't share a file from one space into another, or from one project to another.
// But that should be a default function. I should be able to take the registration of the file and just post it
// directly into any other chat or group or space".
//
// What is proven, on two practice devices and a network of their own on this computer, never the real one
// (RKEYCHAT_DATA in a temporary folder each, scripts/practice-network.mjs). No agent is given a turn.
//
//   node scripts/proof-share-to.mjs    about a minute
//   KEEP=1 …                           keep the devices' folders afterwards
//
//   phone   the account, two projects ("lab" and "other"); a file is dropped into "lab"
//   mac     signs in, shares that file into "other" (POST /api/files/share-to, then the message that carries it)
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
  return { dir, port, get data () { return env.RKEYCHAT_DATA }, cli, http, name, up, down, move, start, lines, rooms, use }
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

const filesOf = async (dev, room) => dev.http('GET', `/api/files${q(room)}`)
const fileOf = async (dev, room, name) => (await filesOf(dev, room)).find((f) => f.name === name)
const here = (dev, room, name, ms) => until(async () => (await fileOf(dev, room, name))?.local, ms)

try {
  console.log('\n— 1. the phone makes the account and two projects; the mac signs in')
  const phone = await device('phone', 'alice')
  await phone.up()
  note(lastLine(await phone.cli('room', 'create', 'lab')))
  note(lastLine(await phone.cli('room', 'create', 'other')))
  const mac = await device('mac', 'alice')
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => { const r = await mac.rooms(); return r.includes('lab') && r.includes('other') }), 'and holds "lab" and "other"')

  console.log('\n— 2. a file is dropped into "lab" on the phone; the mac brings it down')
  const bytes = randomBytes(412_345)
  const att = await phone.http('POST', `/api/upload${q('lab')}&name=plan.html`, null, bytes)
  await phone.http('POST', '/api/send', { room: 'lab', text: 'the plan', att: [att] })
  check(!!await here(mac, 'lab', 'plan.html', 90000), 'it is on the mac, in "lab"')
  check(!(await fileOf(mac, 'other', 'plan.html')), '"other" does not have it')

  console.log('\n— 3. the mac shares it into "other"')
  const got = await mac.http('POST', '/api/files/share-to', { from: 'lab', to: 'other', hash: att.hash }).catch((err) => ({ error: err.message }))
  check(!got.error && got.name === 'plan.html' && got.size === bytes.length, got.error ? `the share answered (it did not: ${mask(got.error)})` : 'the share answered with the file as "other" knows it')
  if (!got.error) await mac.http('POST', '/api/send', { room: 'other', text: 'from lab', att: [got] })
  check((await fileOf(mac, 'other', 'plan.html'))?.local, 'it is listed in "other" on the mac, and is there')
  check((await fileOf(mac, 'lab', 'plan.html'))?.local, '"lab" still has it')
  const onPhone = await here(phone, 'other', 'plan.html', 90000)
  check(!!onPhone, 'the phone has it in "other", brought from the mac')
  if (onPhone) {
    const f = await fileOf(phone, 'other', 'plan.html')
    const res = await fetch(`http://127.0.0.1:${phone.port}/api/file/${f.hash}/plan.html?room=${encodeURIComponent('other')}`)
    const back = Buffer.from(await res.arrayBuffer())
    check(res.ok && back.equals(bytes), `and its bytes are the same (${back.length} of ${bytes.length})`)
  }

  console.log('\n— 4. a file the mac has taken off itself is brought down first, then shared')
  const second = randomBytes(150_000)
  const att2 = await phone.http('POST', `/api/upload${q('lab')}&name=notes.md`, null, second)
  await phone.http('POST', '/api/send', { room: 'lab', text: 'notes', att: [att2] })
  check(!!await here(mac, 'lab', 'notes.md', 90000), 'a second file reached the mac')
  await mac.http('POST', '/api/files/remove', { room: 'lab', hash: att2.hash })
  check(!(await fileOf(mac, 'lab', 'notes.md'))?.local, 'the mac took it off itself')
  const got2 = await mac.http('POST', '/api/files/share-to', { from: 'lab', to: 'other', hash: att2.hash }).catch((err) => ({ error: err.message }))
  check(!got2.error && got2.size === second.length, got2.error ? `it was shared all the same (it was not: ${mask(got2.error)})` : 'it was shared all the same')

  console.log('\n— 5. what is refused')
  const none = await mac.http('POST', '/api/files/share-to', { from: 'lab', to: 'other', hash: 'f'.repeat(64) }).then(() => 'shared', (err) => err.message)
  check(/no such file/.test(none), `a file "lab" does not have: ${none}`)
  const nowhere = await mac.http('POST', '/api/files/share-to', { from: 'lab', to: 'nowhere', hash: att.hash }).then(() => 'shared', (err) => err.message)
  check(/no room/.test(nowhere), `a project this device does not hold: ${nowhere}`)
  const same = await mac.http('POST', '/api/files/share-to', { from: 'lab', to: 'lab', hash: att.hash }).catch((err) => ({ error: err.message }))
  check(same.hash === att.hash, 'into the same project (another conversation): the file as it is, no second copy')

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
