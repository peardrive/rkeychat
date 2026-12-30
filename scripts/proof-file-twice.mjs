// The proof that a file comes down after its download was cut by the app's stop (docs/ROADMAP.md, "Two downloads of
// one file"). Guy, 2026-12-30: "every device is CLEARLY online and connected ... nothing is downloading."
//
// What was wrong, read from his iPhone's log that day: pearcore keeps a record of every download it began and begins
// them all again at each start; the room then begins its own download of the same file; both write one half-made
// file, the first to end moves it away, the second fails ("ENOENT ... rename") and never says it ended, and the
// room waits 90 s and gives up (src/file-clear.js).
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-file-twice.mjs    about a minute, 2 minutes more when it fails
//   BEFORE=<folder> …                    the devices run that checkout instead (one from before the fix, with
//                                        node_modules): step 3 then fails, which is what the phone did
//   KEEP=1 …                             keep the devices' folders afterwards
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
const HERE = mkdtempSync(join(tmpdir(), 'rkc-file-twice-proof-'))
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

async function device (name, human) {
  const dir = mkdtempSync(join(HERE, `dev-${name}-`))
  mkdirSync(join(dir, 'projects'))
  const port = await freePort()
  const env = { ...personEnv(process.env), RKEYCHAT_DATA: join(dir, 'data'), RKEYCHAT_BOOTSTRAP: `127.0.0.1:${netPort}`, RKEYCHAT_SIGN_IN_GRACE_MS: '20000' }
  mkdirSync(env.RKEYCHAT_DATA)
  const cli = async (...args) => { try { const r = await run(process.execPath, [join(tree, 'bin/rkeychat.js'), ...args], { env, cwd: tree, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message).trim().split('\n').pop()}` } }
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
const fileOf = async (dev, name) => (await dev.http('GET', `/api/files${q('lab')}`)).find((f) => f.name === name)
const here = (dev, name, ms) => until(async () => (await fileOf(dev, name))?.local, ms)
async function drop (dev, name, bytes) {
  const att = await dev.http('POST', `/api/upload${q('lab')}&name=${encodeURIComponent(name)}`, null, bytes)
  await dev.http('POST', '/api/send', { room: 'lab', text: name, att: [att] })
  return att
}
const count = async (dev) => {
  const seen = new Set()
  let before
  for (;;) { // the pages of the conversation, newest first
    const page = await dev.http('GET', `/api/log${q('lab')}&limit=200${before ? `&before=${before}` : ''}`)
    for (const m of page.log) if (/^burst \d+$/.test(m.text ?? '')) seen.add(m.text)
    if (!page.hasOlder || !page.log.length) return seen.size
    before = page.log[0].id
  }
}

const MB = 1024 * 1024
const SIZE = Number(process.env.SIZE_MB || 96) * MB
const big = 'film.bin'

try {
  console.log('\n— 1. the phone makes the account and a project; the mac signs in')
  const phone = await device('phone', 'alice')
  await phone.up()
  await phone.cli('room', 'create', 'lab')
  const mac = await device('mac', 'alice')
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab')), 'and holds "lab"')

  console.log(`\n— 2. a file of ${SIZE / MB} MB is posted on the mac; the phone is closed while it comes down`)
  const bytes = randomBytes(SIZE)
  const sum = createHash('sha256').update(bytes).digest('hex')
  const att = await drop(mac, big, bytes)
  // closed as soon as the bytes are on their way: pearcore has its record of the download by then
  const coming = await until(async () => { const f = await fileOf(phone, big); return f?.local ? 'here' : f?.fetching && phone.lines(/\[files\] fetching film\.bin/).length ? 'coming' : null }, 60000)
  if (coming === 'coming') await sleep(Number(process.env.CUT_MS || 250))
  const early = (await fileOf(phone, big).catch(() => null))?.local
  await phone.cut()
  check(coming === 'coming' && !early, early || coming === 'here' ? 'the phone was closed before the file was whole (it was not: the file came down too fast, try SIZE_MB=300)' : 'the phone was closed before the file was whole')

  console.log('\n— 3. the mac is closed too; the phone is opened, then the mac: the file comes down')
  // as on the iPhone: the phone starts with nobody to ask yet, so the download pearcore begins again by itself and
  // the room's own both wait, and both are answered when the mac is heard
  await mac.cut()
  await phone.up()
  await sleep(12000)
  const t = Date.now()
  await mac.up()
  note('the mac is back')
  const back = await here(phone, big, 150000)
  const took = Math.round((Date.now() - t) / 1000)
  check(!!back, back ? `the file is on the phone ${took} s after the mac came back` : `the file is on the phone (it is not, after ${took} s)`)
  check(!back || took < 60, 'and well inside the 90 s after which a fetch gives up')
  said(phone, /\[files\].*film\.bin|ENOENT/, 8)
  const lost = phone.lines(/ENOENT[^\n]*rename/)
  check(lost.length === 0, lost.length ? 'no download found its half-made file gone (one did: "ENOENT ... rename" in the phone\'s log)' : 'no download found its half-made file gone')
  const gave = phone.lines(/film\.bin: nothing arrived/)
  check(gave.length === 0, gave.length ? 'no fetch gave up (one did: "nothing arrived")' : 'no fetch gave up')

  console.log('\n— 4. the file on the phone is the file that was posted')
  const onPhone = await fileOf(phone, big)
  check(onPhone?.hash === att.hash && onPhone?.size === SIZE, `the same file, ${onPhone?.size} bytes`)
  const got = await fetch(`${phone.base}/api/file/${att.hash}/${big}${q('lab')}`).then(async (r) => r.ok ? createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex') : `status ${r.status}`)
  check(got === sum, got === sum ? 'and every byte of it is as it was posted' : `and every byte of it is as it was posted (it is not: ${got.slice(0, 16)})`)
  const loud = phone.lines(/uncaught exception/)
  check(loud.length === 0, `the phone logged no exception nobody caught${loud.length ? `: ${mask(loud[0]).slice(0, 160)}` : ''}`)
  // not this fault, and there before it: the holder leaves a file open when the one it was sending to stops in the
  // middle (pearcore's; the daemon catches it and goes on). Said, not counted.
  const open = mac.lines(/FileHandle object was closed during garbage collection/)
  if (open.length) note(`the mac logged ${open.length} time(s) that a file it was sending was left open (pearcore's own, not counted)`)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGCONT') } catch {} try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
