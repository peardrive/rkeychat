// The proof that a project is never made under a stray key, and that a computer's project reaches the account
// (docs/ROADMAP.md, "A project is a space any device makes; only agents wait on a computer"). Guy, 2026-12-13: "any
// account on the device should be able to create a space", option (a): the computer makes it and works in it at once,
// the device with the account's key signs it in when it is online; and of the two projects the MacBook had made under
// a key of its own: "stop that and move things to the proper, identifiable keys for their device".
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-drafts.mjs      about a minute; one at a time; not part of npm test
//   KEEP=1 …                           keep the devices' folders afterwards
//
//   phone   the account is made here: it holds the account key
//   mac     made a project of its own before it signed in (the shape the MacBook was left in), then signs in
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-drafts-proof-'))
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
  const up = async (extra = {}) => {
    d = spawn(process.execPath, [bin, 'start'], { env: { ...env, ...extra }, cwd: tree, stdio: ['ignore', log, log] }); kids.push(d)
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

const cfgOf = (dev) => JSON.parse(readFileSync(join(dev.data, 'config.json'), 'utf8'))
const heard = async (dev, room) => ((await dev.http('GET', `/api/log${q(room)}`)).log ?? []).filter((r) => r.kind === 'msg').map((r) => r.text)
try {
  console.log('\n— 1. the mac makes a project of its own, under a key of its own; the phone makes the account')
  const phone = await device('phone', 'alice')
  await phone.up()
  note(lastLine(await phone.cli('room', 'create', 'lab')))
  const mac = await device('mac', 'alice')
  await mac.up()
  note(lastLine(await mac.cli('room', 'create', 'flea')))
  check(!!cfgOf(mac).root, 'the mac holds a key of its own (the shape of 2026-12-13)')
  check(!!await mac.cli('send', '--room', 'flea', 'made before the sign-in'), 'and writes in "flea"')
  await mac.http('POST', '/api/agents/add', { name: 'flea-bot', projects: ['flea'] })
  check(await active(mac, 'flea', 'flea-bot'), 'and has an agent of its own in it, @flea-bot')

  console.log('\n— 2. the mac signs into the phone\'s account: its own project is a draft, and the phone signs it in')
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab')), 'and holds "lab"')
  // agents of the mac's other projects (the MacBook had 18 of them): none of them is to be signed into "flea"
  for (const n of ['lab-1', 'lab-2', 'lab-3']) await mac.http('POST', '/api/agents/add', { name: n, projects: ['lab'] })
  await mac.down()
  for (const n of ['lab-1', 'lab-2', 'lab-3']) await mac.cli('identity', 'new', n) // an account of its own, as the MacBook's agents have
  // the adoption as it was on 2026-12-13 (every agent of the computer signed in), to show it is cleaned up after
  await mac.up({ RKEYCHAT_PRACTICE_OLD_ADOPT: '1' })
  check(!!await until(() => !cfgOf(mac).root && !!cfgOf(mac).draftKey), 'the mac\'s own key is kept as its draft key; it holds no account key now')
  check(!!await until(async () => await active(phone, 'flea', 'lab-1') && await active(phone, 'flea', 'lab-3'), 60000), 'replayed: the old adoption signed the agents of the mac\'s other projects into "flea" (the shape of Library, 2026-12-14)')
  await sleep(6000) // the pass that matches agents to projects runs 4 s after the start
  await mac.down()
  await mac.up()
  check(!!await until(async () => (await phone.rooms()).includes('flea'), 60000), 'the phone holds "flea" now')
  check(!!await until(() => cfgOf(mac).rooms.find((r) => r.name === 'flea')?.root === cfgOf(phone).rooms.find((r) => r.name === 'lab')?.root), '"flea" on the mac is under the account\'s key')
  check(!!cfgOf(mac).rooms.find((r) => r.name === 'flea')?.draftWas, 'and says it was a draft')
  check(!!await until(() => active(mac, 'flea', 'flea-bot')), 'its own agent @flea-bot is signed in again, by the mac\'s key')
  check(!!await until(async () => !(await active(mac, 'flea', 'lab-1')) && !(await active(mac, 'flea', 'lab-3'))), 'the agents of the mac\'s other projects are taken out (2026-12-13: all 18 were)')
  check(mac.lines(/"flea": 3 agents of other projects taken out/).length === 1, 'by the mac, once')
  check(!!await until(async () => !(await active(phone, 'flea', 'lab-1')) && !(await active(phone, 'flea', 'lab-2'))), 'and the phone sees them out')
  await sleep(6000)
  check(!(await active(mac, 'flea', 'lab-1')) && !(cfgOf(mac).agentsFound ?? []).some((f) => f.topics.includes(cfgOf(mac).rooms.find((r) => r.name === 'flea').topic) && /^lab-/.test(f.name)), 'and stay out: "flea" is not written down as one of their projects (2026-12-14: they were signed in again)')
  await mac.down(); await mac.up(); await sleep(6000)
  check(!(await active(mac, 'flea', 'lab-2')) && mac.lines(/agents of other projects taken out/).length === 1, 'nor after another start; the clean-up runs once')
  const fleaDir = join(mac.data, cfgOf(mac).rooms.find((r) => r.name === 'flea').dir)
  check(!JSON.parse(readFileSync(join(fleaDir, 'pending.json'), 'utf8')).some((op) => /^lab-/.test(op?.label ?? '')), 'and nothing of theirs waits to be signed in')
  { const t0 = Date.now(); await mac.http('GET', '/api/devices'); check(Date.now() - t0 < 1000, `the mac answers at once (${Date.now() - t0} ms)`) }
  check(!!await until(async () => (await heard(phone, 'flea')).includes('made before the sign-in')), 'the phone reads what the mac wrote in it before')
  note(lastLine(await phone.cli('send', '--room', 'flea', 'hello from the phone')))
  check(!!await until(async () => (await heard(mac, 'flea')).includes('hello from the phone')), 'and the mac reads the phone')

  console.log('\n— 3. the phone is off; the mac makes a project: it works in it at once, the phone signs it in later')
  await phone.down()
  const made = await mac.cli('room', 'create', 'idea')
  note(lastLine(made))
  check(!/ERR/.test(made), 'the mac makes "idea" while the phone is off')
  check(!!cfgOf(mac).rooms.find((r) => r.name === 'idea')?.draft, '"idea" is a draft')
  check(!cfgOf(mac).root, 'no key of the account\'s kind was made on the mac')
  check(!/ERR/.test(await mac.cli('send', '--room', 'idea', 'written while the phone was off')), 'the mac writes in it at once')
  await phone.up()
  check(!!await until(async () => (await phone.rooms()).includes('idea'), 60000), 'the phone, back, holds "idea"')
  check(!!await until(async () => (await heard(phone, 'idea')).includes('written while the phone was off')), 'and reads what was written meanwhile')
  check(!!await until(() => !cfgOf(mac).rooms.find((r) => r.name === 'idea')?.draft), '"idea" is no draft on the mac any more')

  console.log('\n— 4. the phone makes a project with its agent on the mac: made at once; the mac follows with a folder and the agent')
  const made2 = await phone.http('POST', '/api/projects', { name: 'Garden', home: 'mac' })
  check(made2.room?.name === 'Garden' && made2.starts?.name === 'mac', 'made on the phone at once, its agent to come from the mac')
  const garden = await until(async () => (await mac.http('GET', '/api/rooms')).find((r) => r.name === 'Garden' && r.folder))
  check(!!garden && garden.folder.startsWith(join(mac.dir, 'projects')), `the mac holds "Garden" in a folder of its own (${garden ? garden.folder.split('/').slice(-1)[0] : 'none'})`)
  check(!!await until(() => active(phone, 'Garden', 'garden')), 'the mac started @garden and signed it in: the phone has it in "Garden"')
  // (the practice "phone" runs on a computer, so it holds a folder of its own too; a real phone holds none)

  console.log('\n— 4b. from the phone, Add agent on the mac in a project that has one (Guy, 2026-12-13: "the add an agent button doesn\'t work")')
  const asked = await phone.http('POST', '/api/agents/add', { home: 'mac', agent: 'home', name: 'garden-two', projects: ['Garden'] }).catch((e) => ({ error: e.message }))
  check(asked.asked === 'mac' && asked.name === 'garden-two', `the phone asks the mac (${asked.error ?? 'asked'})`)
  check(!!await until(() => active(phone, 'Garden', 'garden-two')), 'the mac started @garden-two and signed it in: the phone has it in "Garden"')
  check(!!cfgOf(mac).participants['garden-two'] && !(await active(mac, 'flea', 'garden-two')), 'it is in "Garden" alone')
  // an agent of yours from another project, brought in by its name: the same agent, never a second one
  const brought = await phone.http('POST', '/api/agents/add', { home: 'mac', agent: 'home', name: 'garden-two', projects: ['flea'], bring: true }).catch((e) => ({ error: e.message }))
  check(brought.asked === 'mac', `the phone asks the mac to bring @garden-two into "flea" (${brought.error ?? 'asked'})`)
  check(!!await until(() => active(phone, 'flea', 'garden-two')), '@garden-two is in "flea" as well')
  check(!Object.keys(cfgOf(mac).participants).some((n) => /^garden-two-\d/.test(n)) && mac.lines(/"flea": @garden-two brought here, as asked/).length === 1, 'the same agent, under its own key: no @garden-two-2')
  await mac.down()
  const made3 = await phone.http('POST', '/api/projects', { name: 'Pond', home: 'mac' })
  check(made3.room?.name === 'Pond' && made3.starts?.name === 'mac', 'with the mac off: made all the same, its agent to come from the mac')
  check(!/ERR/.test(await phone.cli('send', '--room', 'Pond', 'started without the mac')), 'and the phone writes in it at once')
  // and Add agent on the mac for it too, before the mac is back: the two must make one agent (2026-12-13, MovieRoom:
  // its own agent and the one asked for started at the same moment, one agent that answered twice)
  const asked2 = await phone.http('POST', '/api/agents/add', { home: 'mac', agent: 'home', name: 'pond', projects: ['Pond'] }).catch((e) => ({ error: e.message }))
  check(asked2.asked === 'mac', `the phone asks the mac for @pond as well (${asked2.error ?? 'asked'})`)
  await mac.up()
  check(!!await until(async () => (await mac.http('GET', '/api/rooms')).find((r) => r.name === 'Pond' && r.folder), 60000), 'the mac, back, holds "Pond" in a folder')
  check(!!await until(() => active(phone, 'Pond', 'pond'), 60000), 'and @pond is in it')
  check(!!await until(() => mac.lines(/"Pond": @pond is here already, as asked/).length === 1, 20000) && mac.lines(/"Pond": @pond\d* started here/).length === 1 && !Object.keys(cfgOf(mac).participants).some((n) => /^pond-?\d/.test(n)), '@pond started once, whichever came first: the other found it there')
  check(!!await until(async () => (await heard(mac, 'Pond')).includes('started without the mac')), 'the mac reads what was written while it was off')

  console.log('\n— 5. both start again: nothing is asked twice, nothing made twice')
  await mac.down(); await phone.down(); await phone.up(); await mac.up()
  await sleep(8000)
  const four = ['idea', 'flea', 'Garden', 'Pond']
  check((await phone.rooms()).filter((n) => four.includes(n)).length === 4, 'the phone holds "flea", "idea", "Garden" and "Pond", once each')
  check((await mac.rooms()).filter((n) => four.includes(n)).length === 4, 'and so does the mac')
  const agents = Object.keys(cfgOf(mac).participants)
  check(agents.includes('garden') && agents.includes('pond') && !agents.some((n) => /^(garden|pond)\d/.test(n)), 'its two agents, once each')
  check(!cfgOf(mac).root, 'the mac still holds no account key')
  said(mac, /\[account\]|could not/)
  said(phone, /\[account\]|could not/)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
