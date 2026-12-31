// The proof that a file a device holds, and no longer says it holds, is offered again by itself
// (docs/ROADMAP.md, "Held here and said by nobody"). Guy, 2026-12-30: "Why are there dozens of items registered
// that all show offline when we've clearly JUST saved them and you are clearly online?"
//
// What was measured on his MacBook that day: 31 of a project's 147 files were on the Mac's disk and not in
// pearcore's list of who holds what, so every other device took them to be held by nobody (src/file-held.js).
// Here the same state is made on a practice device: the mac shares a file while the phone is closed, the mac is
// closed, and pearcore's record of the file is taken out of the mac's database; the bytes stay where they are.
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-file-held.mjs     about a minute, two more when it fails
//   BEFORE=<folder> …                    the devices run that checkout instead (one from before the fix, with
//                                        node_modules): step 3 then fails, which is what the phone saw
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
const HERE = mkdtempSync(join(tmpdir(), 'rkc-file-held-proof-'))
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

import { readdirSync, statSync } from 'node:fs'
const name = 'page.html'
const find = (dir, re, out = []) => { for (const e of readdirSync(dir)) { const p = join(dir, e); const s = statSync(p); if (s.isDirectory()) find(p, re, out); else if (re.test(e)) out.push(p) } return out }
const sql = async (db, q) => (await run('/usr/bin/sqlite3', [db, q])).stdout.trim()

try {
  console.log('\n— 1. the phone makes the account and a project; the mac signs in')
  const phone = await device('phone', 'alice')
  await phone.up()
  await phone.cli('room', 'create', 'lab')
  const mac = await device('mac', 'alice')
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab')), 'and holds "lab"')

  console.log('\n— 2. the phone is closed; a file is posted on the mac; the mac is closed and loses its record of it')
  await phone.cut()
  const bytes = randomBytes(260153)
  const sum = createHash('sha256').update(bytes).digest('hex')
  const att = await drop(mac, name, bytes)
  check((await fileOf(mac, name))?.local, 'the file is on the mac')
  await sleep(1500)
  await mac.cut()
  const dbs = find(join(mac.dir, 'data', 'pearcore'), /\.(db|sqlite|sqlite3)$/)
  let took = 0
  for (const db of dbs) {
    const has = await sql(db, "select count(*) from sqlite_master where name='file_registry'").catch(() => '0')
    if (has !== '1') continue
    const n = Number(await sql(db, `select count(*) from file_registry where root_hash='${att.hash}'`))
    if (!n) continue
    await sql(db, `delete from file_index where file_registry_id in (select id from file_registry where root_hash='${att.hash}'); delete from file_registry where root_hash='${att.hash}'`)
    took += n
  }
  check(took > 0, `pearcore's record of the file is out of the mac's database (${took} row(s))`)

  console.log('\n— 3. both are opened again; the mac says it holds the file, and the phone brings it down')
  await mac.up()
  check((await fileOf(mac, name))?.local, 'the bytes are still on the mac')
  await phone.up()
  const t = Date.now()
  const back = await here(phone, name, 120000)
  const s = Math.round((Date.now() - t) / 1000)
  check(!!back, back ? `the file is on the phone ${s} s after it was opened` : `the file is on the phone (it is not, after ${s} s: the phone was never told anybody holds it)`)
  said(mac, /\[files\].*(held here|page\.html)/, 6)
  const onPhone = await fileOf(phone, name)
  if (!back) note(`the phone lists it as: here ${!!onPhone?.local}, holders on ${onPhone?.providers ?? '?'}`)
  const got = back ? await fetch(`${phone.base}/api/file/${att.hash}/${name}${q('lab')}`).then(async (r) => r.ok ? createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex') : `status ${r.status}`) : 'not here'
  check(got === sum, got === sum ? 'and every byte of it is as it was posted' : `and every byte of it is as it was posted (${got.slice(0, 16)})`)
  const loud = [phone, mac].flatMap((d) => d.lines(/uncaught exception/))
  check(loud.length === 0, `neither device logged an exception nobody caught${loud.length ? `: ${mask(loud[0]).slice(0, 160)}` : ''}`)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGCONT') } catch {} try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
