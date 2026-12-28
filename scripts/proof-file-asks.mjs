// The proof that a file comes down although the first answer to "send me that file" was lost, and that a device in
// one of our projects is never shut out by the rate limit (docs/ROADMAP.md, "A file that is posted and never
// retrieved"). Guy, 2026-12-28: "I'm STILL having trouble with downloading any of the files in the files list.
// Things are getting instantly posted and then not being retrieved."
//
// What was wrong, measured on his iPhone that day:
//   - right after the phone's start the MacBook sent it 136 messages in one second; the phone's pearcore shut the
//     MacBook out for the next second and dropped 46 messages, the answer to the phone's request for a file among
//     them (src/admitted-peers.js);
//   - pearcore asks a device for a file once and waits for that answer for as long as the download lives, so the
//     phone waited 90 s for 3859 bytes and gave up, three times (src/file-ask.js).
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-file-asks.mjs     about a minute
//   BEFORE=<folder> …                    the devices run that checkout instead (one from before the fix, with
//                                        node_modules): steps 3 and 4 then fail, which is what the phone did
//   KEEP=1 …                             keep the devices' folders afterwards
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { randomBytes } from 'node:crypto'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = process.env.BEFORE || new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-file-asks-proof-'))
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
  return { dir, cli, http, name, up, freeze, cut, start, lines, rooms }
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

try {
  console.log('\n— 1. the phone makes the account and a project; the mac signs in')
  const phone = await device('phone', 'alice')
  await phone.up()
  await phone.cli('room', 'create', 'lab')
  const mac = await device('mac', 'alice')
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab')), 'and holds "lab"')

  console.log('\n— 2. a small file is posted on the mac; the phone brings it down by itself')
  const page = await drop(mac, 'what-you-said.md', randomBytes(3859))
  check(!!await here(phone, 'what-you-said.md', 60000), 'it is on the phone')

  console.log('\n— 3. the mac says 150 things in one second; the phone hears every one')
  const t0 = Date.now()
  await Promise.all(Array.from({ length: 150 }, (_, i) => mac.http('POST', '/api/send', { room: 'lab', text: `burst ${i + 1}` })))
  note(`sent in ${Date.now() - t0} ms`)
  await sleep(2500)
  const heard = await count(phone)
  const shut = phone.lines(/sender is throttled/)
  check(shut.length === 0, shut.length ? 'the phone did not shut the mac out (it did: its log says "Message dropped: sender is throttled")' : 'the phone did not shut the mac out')
  check(heard === 150, `all 150 are on the phone 2.5 s later (${heard})`)
  const limit = (await phone.http('GET', '/api/debug')).rateLimit
  if (limit) note(`the phone's rate limit: ${Object.values(limit).map((v) => `${v.admitted ? 'one of ours' : 'a stranger'}, ${v.dropped} dropped`).join('; ') || 'nobody counted (none of ours is)'}`)

  console.log('\n— 4. the phone asks for the file again while the mac stands still; the mac is closed and opened; the answer was lost')
  await phone.http('POST', '/api/files/remove', { room: 'lab', hash: page.hash })
  check(!(await fileOf(phone, 'what-you-said.md'))?.local, 'the file is off the phone')
  mac.freeze()
  const t = Date.now()
  const asked = phone.http('POST', '/api/fetch', { room: 'lab', hash: page.hash }).then(() => true, (err) => String(err.message))
  await sleep(3000)
  await mac.cut()
  await mac.up()
  note('the mac is back')
  const back = await asked
  const took = Math.round((Date.now() - t) / 1000)
  check(back === true, back === true ? `the file came down ${took} s after the phone first asked` : `the file came down (it did not, after ${took} s: ${mask(back)})`)
  check(back !== true || took < 60, 'and well inside the 90 s after which a fetch gives up')
  said(phone, /\[files\].*what-you-said/, 6)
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
