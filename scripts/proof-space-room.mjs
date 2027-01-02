// The proof of a room of the new model (docs/rooms-on-spaces.md, "The first slice", 3) on real pearcore: its access
// policy, not a test wire, decides who reads the space. Guy, 2027-01-01: "I want to test it quickly and then migrate."
//
// Two practice devices and a network of their own on this computer, never the real one: each has its own data
// folder (RKEYCHAT_DATA) in a temporary folder, and its own network (scripts/practice-network.mjs). No agent is given
// a turn here, so none thinks and no token is spent.
//
//   node scripts/proof-space-room.mjs      a minute or two; not part of npm test
//   KEEP=1 …                               keep the devices' folders afterwards
//
//   mac   guy: makes "house" as a room of the new model, with his agent kimi
//   pc    jeff: another person with an account of his own, invited
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js'
const run = promisify(execFile)
const tree = new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-space-proof-'))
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
  const up = async () => {
    d = spawn(process.execPath, [bin, 'start'], { env, cwd: tree, stdio: ['ignore', log, log] }); kids.push(d)
    for (let i = 0; i < 120; i++) { try { await http('GET', '/api/rooms'); return true } catch { await sleep(250) } }
    return false
  }
  const down = async () => { const gone = new Promise((r) => d.once('exit', r)); d.kill('SIGTERM'); await gone }
  const start = (...args) => { const p = spawn(process.execPath, [bin, ...args], { env, cwd: tree, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); p.done = new Promise((r) => p.on('exit', (code) => r({ code }))); return p }
  const lines = (re) => readFileSync(logFile, 'utf8').split('\n').filter((l) => re.test(l))
  const rooms = async () => (await http('GET', '/api/rooms')).map((r) => r.name).sort()
  return { dir, data: env.RKEYCHAT_DATA, cli, http, name, up, down, start, lines, rooms }
}
const until = async (fn, ms = 45000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v } catch {} if (Date.now() > end) return null; await sleep(400) } }
const q = (room) => `?room=${encodeURIComponent(room)}`
const state = (dev, room) => dev.http('GET', `/api/state${q(room)}`).then((s) => s.current)
const active = async (dev, room, who) => ((await state(dev, room))?.participants ?? []).some((p) => p.name === who && p.status === 'active')
const acct = (dev) => dev.http('GET', '/api/account')
const said = (dev, re, most = 8) => { for (const l of dev.lines(re).slice(-most)) console.log('        | ' + l.replace(/[0-9a-f]{16,}/g, '…').slice(0, 200)) }


const participants = async (dev, room) => ((await state(dev, room))?.participants ?? []).filter((p) => p.status === 'active').map((p) => `${p.name}:${p.role}`).sort().join(' ')
const texts = async (dev, room) => ((await state(dev, room))?.messages ?? (await state(dev, room))?.records ?? []).map((m) => m.text)
const heard = async (dev, room, text) => JSON.stringify(await dev.http('GET', `/api/state${q(room)}`)).includes(text)

try {
  const mac = await device('mac', 'guy')
  const pc = await device('pc', 'jeff')
  await mac.cli('add', 'kimi')
  check(await mac.up() && await pc.up(), 'both practice devices are up')

  console.log('\n— 1. a room of the new model, with an agent')
  const made = await mac.http('POST', '/api/rooms', { name: 'house', model: 'space', members: ['kimi'] }).catch((e) => ({ error: e.message }))
  check(!made.error, `mac makes "house" on the new model${made.error ? ': ' + made.error : ''}`)
  check(existsSync(join(mac.data, 'accounts.json')), 'the account trees are kept in accounts.json')
  note(await participants(mac, 'house'))
  check(/guy:human/.test(await participants(mac, 'house')) && /kimi:agent/.test(await participants(mac, 'house')), 'guy and his agent kimi are in it')

  console.log('\n— 2. jeff is invited, the mac says yes')
  const inv = await mac.cli('invite', '--room', 'house')
  const link = inv.split('\n').map((l) => l.trim()).find((l) => l.startsWith('pearcore://'))
  check(!!link, 'the mac makes an invitation to "house"')
  const join1 = pc.start('room', 'join', link)
  const ask = await until(async () => (await mac.http('GET', '/api/login/pending')).asking[0], 60000)
  check(!!ask, 'the mac is asked')
  if (ask) await mac.cli('invitations', 'grant', ask.topic.slice(0, 12))
  const j = await Promise.race([join1.done, sleep(90000).then(() => null)])
  check(j?.code === 0 && (await pc.rooms()).includes('house'), 'jeff joined "house"')
  const same = await until(async () => { const a = await participants(pc, 'house'); return a === await participants(mac, 'house') && /jeff/.test(a) ? a : null }, 60000)
  check(!!same, `both devices list the same members: ${same ?? await participants(pc, 'house')}`)

  console.log('\n— 3. they talk, the agent too')
  await mac.cli('send', '--room', 'house', 'guy says hi')
  await mac.cli('send', '--room', 'house', '--as', 'kimi', 'kimi says hi')
  check(!!await until(() => heard(pc, 'house', 'guy says hi'), 45000), 'guy\'s message reached jeff')
  check(!!await until(() => heard(pc, 'house', 'kimi says hi'), 45000), 'the agent\'s message reached jeff')
  await pc.cli('send', '--room', 'house', 'jeff says hi')
  check(!!await until(() => heard(mac, 'house', 'jeff says hi'), 45000), 'jeff\'s message reached the mac')

  console.log('\n— 4. jeff is taken out: at once, and the space stops answering him')
  await mac.http('POST', '/api/members/remove', { room: 'house', name: 'jeff' })
  check(!/jeff/.test(await participants(mac, 'house')), 'the mac no longer lists jeff')
  await sleep(3000)
  await pc.cli('send', '--room', 'house', 'jeff after')
  await sleep(8000)
  check(!await heard(mac, 'house', 'jeff after'), 'what jeff writes after is not taken')
  check(await heard(mac, 'house', 'jeff says hi'), 'what he wrote before stays')
  await mac.cli('send', '--room', 'house', 'guy after')
  await sleep(8000)
  check(!await heard(pc, 'house', 'guy after'), 'and nothing new reaches him: pearcore no longer sends to his device')

  console.log('\n— 5. the mac starts again: the room is as it was')
  await mac.down(); await mac.up(); await sleep(3000)
  check(/guy:human/.test(await participants(mac, 'house')) && /kimi:agent/.test(await participants(mac, 'house')) && !/jeff/.test(await participants(mac, 'house')), `after a start: ${await participants(mac, 'house')}`)
  said(mac, /refused|could not|Error/)
  said(pc, /refused|could not|Error/)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
