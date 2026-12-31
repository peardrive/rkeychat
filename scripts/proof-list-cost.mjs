// The proof of what the member lists cost a start, before and after (docs/ROADMAP.md, "A start that puts first what
// the person needs", pieces 1, 2 and 5). Guy, 2026-12-30, phone debug note 19-14-48: "downloading the new
// conversation that I just created, that actually took way longer than it should have ... run some tests and figure
// out why there is a delay".
//
// What was wrong, measured on his iPhone that day: every hello carries the whole member list of every project, and
// the phone checked every signature of every list again, also of the lists it held, in JavaScript without a
// compiler: 206 lists in 55 s, 19.4 s of checking.
//
// Here: a computer with an account of PROJECTS projects (37, as his phone had) and AGENTS agents in each, and a
// "phone" signed into it, run with `node --jitless` (JavaScript without a compiler, as on the phone). The phone is
// started three times, each time after the computer made a project and wrote in it while the phone was off:
//   before   the lists checked as they were (RKEYCHAT_PRACTICE_OLD_LISTS: the whole list each time, in JavaScript)
//   after    a list already held is not checked again (rkey 0.0.2), ed25519 signatures by compiled sodium, hashes
//            by compiled sodium (rkey 0.0.3); no list on disk has a seal yet, as at the first start after an update
//   again    the start after that: the lists on disk are opened by their seals (src/list-seal.js)
// and each time the numbers of GET /api/debug (`lists`) are read after WATCH seconds.
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-list-cost.mjs     about eight minutes
//   PROJECTS=12 AGENTS=1 WATCH=30 …      a smaller account, a shorter look
//   KEEP=1 …                             keep the devices' folders afterwards
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = new URL('..', import.meta.url).pathname
const PROJECTS = Number(process.env.PROJECTS) || 37
const AGENTS = process.env.AGENTS === '0' ? 0 : Number(process.env.AGENTS) || 2
const WATCH = (Number(process.env.WATCH) || 60) * 1000
const HERE = mkdtempSync(join(tmpdir(), 'rkc-list-cost-proof-'))
// this process opens no data folder of its own: named all the same
process.env.RKEYCHAT_DATA = join(HERE, 'nobody')
console.log(`practice devices in ${HERE}: ${PROJECTS} projects, ${AGENTS} agents in each`)
const freePort = () => new Promise((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const T = Date.now(); const stamp = () => `${String(Math.round((Date.now() - T) / 1000)).padStart(4)}s `
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(stamp() + `${ok ? 'PASS' : 'FAIL'}  ${what}`) }
const note = (what) => console.log(stamp() + `      ${what}`)
const mask = (s) => String(s).replace(/pearcore:\/\/\S+/g, 'pearcore://…').replace(/[0-9a-zA-Z_-]{40,}/g, '…')
const netPort = await freePort()
kids.push(spawn(process.execPath, [join(tree, 'scripts/practice-network.mjs'), String(netPort), String(process.pid)], { stdio: 'ignore' }))
await sleep(800)

async function device (name, human) {
  const dir = mkdtempSync(join(HERE, `dev-${name}-`))
  mkdirSync(join(dir, 'projects'))
  const port = await freePort()
  const env = { ...personEnv(process.env), RKEYCHAT_DATA: join(dir, 'data'), RKEYCHAT_BOOTSTRAP: `127.0.0.1:${netPort}`, RKEYCHAT_SIGN_IN_GRACE_MS: '20000' }
  mkdirSync(env.RKEYCHAT_DATA)
  const bin = join(tree, 'bin/rkeychat.js')
  const cli = async (...args) => { try { const r = await run(process.execPath, [bin, ...args], { env, cwd: tree, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message)}` } }
  await cli('init', '--name', name, '--human', human, '--port', String(port))
  writeFileSync(join(env.RKEYCHAT_DATA, 'settings.json'), JSON.stringify({ workspace: join(dir, 'projects'), workspaceChosen: true }))
  const logFile = join(dir, 'daemon.log')
  const log = openSync(logFile, 'a')
  let d = null
  const http = async (method, path, payload) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined })
    const v = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(v.error || `${res.status}`)
    return v
  }
  // `node`: arguments for node itself (--jitless: JavaScript without a compiler, as the phone runs it)
  const up = async (extra = {}, node = []) => {
    d = spawn(process.execPath, [...node, bin, 'start'], { env: { ...env, ...extra }, cwd: tree, stdio: ['ignore', log, log] }); kids.push(d)
    for (let i = 0; i < 480; i++) { try { await http('GET', '/api/rooms'); return true } catch { await sleep(250) } }
    return false
  }
  const down = async () => { const gone = new Promise((r) => d.once('exit', r)); d.kill('SIGTERM'); await gone }
  const start = (...args) => { const p = spawn(process.execPath, [bin, ...args], { env, cwd: tree, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); p.done = new Promise((r) => p.on('exit', (code) => r({ code }))); return p }
  const lines = (re) => readFileSync(logFile, 'utf8').split('\n').filter((l) => re.test(l))
  const rooms = async () => (await http('GET', '/api/rooms')).map((r) => r.name).sort()
  return { dir, data: env.RKEYCHAT_DATA, cli, http, name, up, down, start, lines, rooms }
}
const until = async (fn, ms = 45000, every = 400) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v } catch {} if (Date.now() > end) return null; await sleep(every) } }
const q = (room) => `?room=${encodeURIComponent(room)}`
const heard = async (dev, room) => ((await dev.http('GET', `/api/log${q(room)}`)).log ?? []).filter((r) => r.kind === 'msg').map((r) => r.text)
const chainLen = async (dev, room) => ((await dev.http('GET', `/api/state${q(room)}`)).current?.participants ?? []).length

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
  const end = await Promise.race([login.done, sleep(120000).then(() => null)])
  return end?.code === 0
}

const s1 = (ms) => (ms / 1000).toFixed(1) + ' s'
const runs = {}
try {
  console.log(`\n— 1. the computer makes the account: ${PROJECTS} projects, ${AGENTS} agents in each`)
  const mac = await device('mac', 'alice')
  await mac.up()
  const names = Array.from({ length: PROJECTS }, (_, i) => `project-${String(i + 1).padStart(2, '0')}`)
  for (const n of names) await mac.cli('room', 'create', n)
  check((await mac.rooms()).filter((n) => names.includes(n)).length === PROJECTS, `the computer holds ${PROJECTS} projects`)
  for (let i = 1; i <= AGENTS; i++) await mac.http('POST', '/api/agents/add', { name: `helper-${i}`, projects: names })
  await mac.cli('send', '--room', names[0], 'written before the phone came')

  console.log('\n— 2. the phone signs into the account and takes every project')
  const phone = await device('phone', 'alice')
  await phone.up()
  check(await signIn(mac, phone), 'the phone is signed in')
  check(!!await until(async () => (await phone.rooms()).filter((n) => names.includes(n)).length === PROJECTS, 240000, 2000), `and holds the ${PROJECTS} projects`)
  check(!!await until(async () => (await heard(phone, names[0])).includes('written before the phone came'), 120000, 2000), 'and reads what was written in the first')
  await sleep(20000) // every project has said where it stands
  note(`a project's list names ${await chainLen(phone, names[PROJECTS - 1])} keys`)

  const MODES = ['before', 'after', 'again']
  for (const mode of MODES) {
    console.log(`\n— ${3 + MODES.indexOf(mode)}. ${mode}: the phone is off, the computer makes a project and writes in it; the phone starts (no compiler)`)
    await phone.down()
    if (mode === 'after') { // as at the first start after the update: no list has a seal
      let gone = 0
      for (const dir of readdirSync(join(phone.data, 'rooms'))) for (const f of readdirSync(join(phone.data, 'rooms', dir))) if (f.startsWith('seal-')) { rmSync(join(phone.data, 'rooms', dir, f)); gone++ }
      note(`${gone} seals of the earlier starts taken away`)
    }
    const fresh = `made-${mode}`
    await mac.cli('room', 'create', fresh)
    await mac.cli('send', '--room', fresh, `the first words, ${mode}`)
    await sleep(3000)
    const t0 = Date.now()
    const ok = await phone.up(mode === 'before' ? { RKEYCHAT_PRACTICE_OLD_LISTS: '1' } : {}, ['--jitless'])
    const listens = Date.now() - t0
    check(ok, `the phone's page answers after ${s1(listens)}`)
    const holds = await until(async () => (await phone.rooms()).includes(fresh), 180000, 250) ? Date.now() - t0 : null
    const reads = await until(async () => (await heard(phone, fresh)).includes(`the first words, ${mode}`), 180000, 250) ? Date.now() - t0 : null
    check(reads != null, `the phone reads the new project's first words ${reads == null ? 'never (3 min)' : 'after ' + s1(reads)}`)
    await sleep(Math.max(0, WATCH - (Date.now() - t0)))
    const d = (await phone.http('GET', '/api/debug')).lists
    runs[mode] = { listens, holds, reads, ...d }
    note(`${Math.round((Date.now() - t0) / 1000)} s after its start: ${d.lists} lists checked in ${s1(d.ms)} (from disk ${d.byPlace.disk?.lists ?? 0} in ${s1(d.byPlace.disk?.ms ?? 0)}, heard ${d.byPlace.heard?.lists ?? 0} in ${s1(d.byPlace.heard?.ms ?? 0)}); ${d.hellos} hellos said`)
    note(`signatures checked: ${d.signatures.bip340} of the account's kind, ${d.signatures.ed25519} of devices and agents (${d.signatures.fast} by compiled code), ${d.signatures.held} not checked again (sealed); compiled check ${d.compiled.on ? `on, ${d.compiled.msEach} ms each` : `off (${d.compiled.why})`}, compiled hash ${d.compiled.hash.on ? 'on' : `off (${d.compiled.hash.why})`}; lists on disk: ${d.seals.opened} by their seal, ${d.seals.whole} whole`)
  }

  console.log('\n— 6. before, after, and the start after that')
  const b = runs.before; const a = runs.after; const g = runs.again
  const diskMs = (r) => r.byPlace.disk?.ms ?? 0
  const heardMs = (r) => r.byPlace.heard?.ms ?? 0
  const sigs = (r) => r.signatures.bip340 + r.signatures.ed25519
  check(b.compiled.on === false && b.signatures.fast === 0, 'before: every signature in JavaScript')
  check(a.compiled.on === true && a.signatures.fast > 0, `after: the compiled check is on and said yes ${a.signatures.fast} times`)
  check((a.byPlace.heard?.lists ?? 0) > PROJECTS, `after: the phone heard ${a.byPlace.heard?.lists ?? 0} lists it held (as many as before: ${b.byPlace.heard?.lists ?? 0})`)
  // what is left after: an entry's id is a hash, made in JavaScript for every entry heard (0.85 ms for 1 KB without a
  // compiler, measured 2026-12-30), and the lists that really are new
  check(heardMs(a) * 2.5 < heardMs(b), `the lists the phone heard cost ${s1(heardMs(b))} before and ${s1(heardMs(a))} after (${(heardMs(b) / Math.max(1, heardMs(a))).toFixed(1)} times less)`)
  check(sigs(a) * 2 < sigs(b), `signatures checked: ${sigs(b)} before, ${sigs(a)} after`)
  check(a.signatures.ed25519 - a.signatures.fast < 5, 'after: the signatures of devices and agents were all checked by compiled code')
  check(b.compiled.hash.on === false && a.compiled.hash.on === true && g.compiled.hash.on === true, 'the compiled hash: off before, on after')
  check(b.seals.opened === 0 && a.seals.opened === 0 && a.seals.whole >= PROJECTS, `after (no seals yet): ${a.seals.whole} lists on disk checked whole, and sealed`)
  check(g.seals.opened >= PROJECTS && g.seals.whole <= 2, `the start after that: ${g.seals.opened} lists on disk opened by their seal, ${g.seals.whole} whole`)
  check(g.signatures.held > 0 && sigs(g) * 3 < sigs(a), `signatures checked: ${sigs(b)} before, ${sigs(a)} after, ${sigs(g)} the start after that (${g.signatures.held} of sealed lists not checked again; ${g.signatures.bip340} of the account's kind left)`)
  check(diskMs(g) * 3 < diskMs(a), `the lists read from disk at the start: ${s1(diskMs(b))} before, ${s1(diskMs(a))} after (every signature, once), ${s1(diskMs(g))} the start after that`)
  note(`the lists the phone heard, the start after that: ${s1(heardMs(g))}`)
  note(`the page answers: ${s1(b.listens)} before, ${s1(a.listens)} after, ${s1(g.listens)} the start after that`)
  const said = (r) => r.reads == null ? 'never' : s1(r.reads)
  note(`the new project's first words read: ${said(b)} before, ${said(a)} after, ${said(g)} the start after that`)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
