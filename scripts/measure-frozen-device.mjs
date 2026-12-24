// Experiment: a device frozen (as iOS freezes the phone app in the background) and woken again.
// How long until it and the computer hear each other again? Practice devices and a network of their own only.
//   node scripts/measure-frozen-device.mjs <seconds frozen> [<seconds frozen> ...]      (ROOMS=8 by default)
// Measured 2026-12-23 (docs/ROADMAP.md, "The MacBook shown as offline"): 20 s frozen, back at once; 90 s, 53 s;
// 300 s, 4 s; 700 s, under a second. A network of its own has no routers in the way: it measures the app and the library, not a home.
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
import { fileURLToPath } from 'node:url'
const run = promisify(execFile)
const tree = fileURLToPath(new URL('..', import.meta.url))
const HERE = mkdtempSync(join(tmpdir(), 'rkc-freeze-'))
process.env.RKEYCHAT_DATA = join(HERE, 'nobody')
console.log(`practice devices in ${HERE}`)
const freePort = () => new Promise((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const T = Date.now(); const stamp = () => `${String(Math.round((Date.now() - T) / 1000)).padStart(5)}s `
const note = (what) => console.log(stamp() + what)
const netPort = await freePort()
kids.push(spawn(process.execPath, [join(tree, 'scripts/practice-network.mjs'), String(netPort), String(process.pid)], { stdio: 'ignore' }))
await sleep(800)
async function device (name, human) {
  const dir = mkdtempSync(join(HERE, `dev-${name}-`))
  mkdirSync(join(dir, 'projects'))
  const port = await freePort()
  const env = { ...personEnv(process.env), RKEYCHAT_DATA: join(dir, 'data'), RKEYCHAT_BOOTSTRAP: `127.0.0.1:${netPort}`, RKEYCHAT_SIGN_IN_GRACE_MS: '20000', RKEYCHAT_DEBUG: process.env.DEBUG_DEVICES ? '1' : '' }
  mkdirSync(env.RKEYCHAT_DATA)
  const bin = join(tree, 'bin/rkeychat.js')
  const cli = async (...args) => { try { const r = await run(process.execPath, [bin, ...args], { env, cwd: tree, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message).trim().split('\n').pop()}` } }
  await cli('init', '--name', name, '--human', human, '--port', String(port))
  writeFileSync(join(env.RKEYCHAT_DATA, 'settings.json'), JSON.stringify({ workspace: join(dir, 'projects'), workspaceChosen: true }))
  const logFile = join(dir, 'daemon.log')
  const log = openSync(logFile, 'a')
  let d = null
  const http = async (method, path, payload) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(8000) })
    const v = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(v.error || `${res.status}`)
    return v
  }
  const up = async () => {
    d = spawn(process.execPath, [bin, 'start'], { env, cwd: tree, stdio: ['ignore', log, log] }); kids.push(d)
    for (let i = 0; i < 120; i++) { try { await http('GET', '/api/rooms'); return true } catch { await sleep(250) } }
    return false
  }
  const start = (...args) => { const p = spawn(process.execPath, [bin, ...args], { env, cwd: tree, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); p.done = new Promise((r) => p.on('exit', (code) => r({ code }))); return p }
  const lines = (re) => readFileSync(logFile, 'utf8').split('\n').filter((l) => re.test(l))
  const rooms = async () => (await http('GET', '/api/rooms')).map((r) => r.name).sort()
  return { dir, cli, http, name, up, start, lines, rooms, freeze: () => d.kill('SIGSTOP'), thaw: () => d.kill('SIGCONT'), logFile }
}
const until = async (fn, ms = 45000, every = 400) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v } catch {} if (Date.now() > end) return null; await sleep(every) } }
const q = (room) => `?room=${encodeURIComponent(room)}`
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
const heard = async (dev, room) => ((await dev.http('GET', `/api/log${q(room)}`)).log ?? []).filter((r) => r.kind === 'msg').map((r) => r.text)
const conns = async (dev) => (await dev.http('GET', '/api/debug')).swarmConnections.length
const online = async (dev, other) => !!(await dev.http('GET', '/api/devices')).find((d) => d.name === other)?.online
const ROOMS = Number(process.env.ROOMS || 8)
try {
  const phone = await device('phone', 'alice')
  await phone.up()
  const names = []
  for (let i = 0; i < ROOMS; i++) { names.push(`room ${i}`); await phone.cli('room', 'create', `room ${i}`) }
  const mac = await device('mac', 'alice')
  await mac.up()
  note(`mac signed in: ${await signIn(phone, mac)}`)
  note(`mac holds every room: ${!!await until(async () => names.every((n) => true) && (await mac.rooms()).length >= ROOMS, 90000)} (${(await mac.rooms()).length})`)
  await until(async () => await online(phone, 'mac') && await online(mac, 'phone'), 60000)
  note(`before: phone holds ${await conns(phone)} connection(s), mac ${await conns(mac)}; each says the other is online: ${await online(phone, 'mac')} / ${await online(mac, 'phone')}`)
  let n = 0
  for (const secs of process.argv.slice(2).map(Number)) {
    n++
    console.log(`\n— the phone frozen for ${secs} s`)
    phone.freeze()
    const t0 = Date.now()
    // while it is frozen the mac writes into a room, as an agent that answers would
    await sleep(Math.min(secs * 1000 / 2, 20000))
    await mac.http('POST', '/api/send', { room: names[0], text: `from the mac ${n}` }).catch((e) => note('mac send: ' + e.message))
    await until(async () => (await conns(mac)) === 0, Math.max(0, secs * 1000 - (Date.now() - t0)), 500).then((v) => note(`the mac ${v ? `let the connection go after ${Math.round((Date.now() - t0) / 1000)} s` : 'still holds the connection at the thaw'}`))
    await sleep(Math.max(0, secs * 1000 - (Date.now() - t0)))
    note(`at the thaw the mac says the phone is online: ${await online(mac, 'phone')}, connections ${await conns(mac)}`)
    phone.thaw()
    const t1 = Date.now(); const since = () => `${((Date.now() - t1) / 1000).toFixed(1)} s`
    await until(() => phone.http('GET', '/api/rooms'), 20000, 100); note(`the phone answers its own page after ${since()}`)
    phone.http('POST', '/api/send', { room: names[1 % ROOMS], text: `from the phone ${n}` }).catch((e) => note('phone send: ' + e.message))
    const a = until(async () => (await heard(phone, names[0])).includes(`from the mac ${n}`), 900000, 250).then((v) => note(`the phone ${v ? `has what the mac wrote while it was frozen after ${since()}` : 'NEVER got what the mac wrote (15 min)'}`))
    const b = until(async () => (await heard(mac, names[1 % ROOMS])).includes(`from the phone ${n}`), 900000, 250).then((v) => note(`the mac ${v ? `has what the phone wrote at the thaw after ${since()}` : 'NEVER got what the phone wrote (15 min)'}`))
    const c = until(async () => (await conns(phone)) > 0 && (await conns(mac)) > 0, 900000, 250).then((v) => note(`both hold a connection ${v ? `after ${since()}` : 'NEVER (15 min)'}`))
    await Promise.all([a, b, c])
    await sleep(25000) // a presence round
    note(`then: each says the other is online: ${await online(phone, 'mac')} / ${await online(mac, 'phone')}`)
    const deafMac = mac.lines(/no traffic for/).length; const deafPhone = phone.lines(/no traffic for/).length
    note(`"no traffic" lines so far: mac ${deafMac}, phone ${deafPhone}`)
  }
} finally {
  for (const k of kids) { try { k.kill('SIGCONT') } catch {} try { k.kill('SIGTERM') } catch {} }
  await sleep(500)
  process.exit(0)
}
