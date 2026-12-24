// The proof of getting an agent back (docs/ROADMAP.md, "Getting an agent back, and adding one in two or three
// steps", pieces 1 to 3). Guy, 2026-12-12: "agents come back automatically, but notifies with an undo button", "let
// the warm keys sign them in ... with root able to ban or override", "the devices own key is the signer".
//
// Two practice devices and a network of their own on this computer, never the real one: each has its own data
// folder (RKEYCHAT_DATA) in a temporary folder, and its own network (scripts/practice-network.mjs). No agent is given
// a turn here, so none thinks and no token is spent.
//
//   node scripts/proof-agents-back.mjs      about a minute and a half; one at a time; not part of npm test
//   KEEP=1 …                                keep the devices' folders afterwards
//
//   mac     the account is made here: it holds the account key, and the project "house"
//   zorin   signed in the normal way; it forgot its agent: the agent's folder is all that is left of it
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-agents-proof-'))
// this process writes one agent's key file, into a practice folder, and opens no data folder: named all the same
process.env.RKEYCHAT_DATA = join(HERE, 'nobody')
const { addParticipant, agentSession } = await import('../src/config.js')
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

const AGENT = 'house-manager'
try {
  console.log('\n— 1. the account on the mac, with a project; zorin signs in the normal way, with no agent')
  const mac = await device('mac', 'alice')
  await mac.up()
  note(lastLine(await mac.cli('room', 'create', 'house')))
  note(lastLine(await mac.cli('room', 'create', 'lab')))
  const zorin = await device('zorin', 'alice')
  await zorin.up()
  check(await signIn(mac, zorin), 'zorin is signed in')
  check(!!await until(async () => (await zorin.rooms()).includes('house')), 'and holds "house"')
  const topic = (await mac.http('GET', '/api/rooms')).find((r) => r.name === 'house').topic

  console.log('\n— 2. zorin forgot its agent: only the folder is left, with the agent\'s key and its place in a conversation of "house"')
  const folder = join(zorin.dir, 'projects', 'House Manager'); mkdirSync(folder)
  const kept = { participants: {} }
  addParticipant(kept, AGENT, { role: 'agent', bridge: { kind: 'claude', dir: folder }, keyFile: join(folder, '.rkeychat', 'agent.json') })
  agentSession(kept.participants[AGENT], topic, 'the-conversation-it-was-in')
  // and a listener's folder, which has never been in a conversation: found, and left as it is
  const listener = join(zorin.dir, 'projects', 'listener'); mkdirSync(listener)
  addParticipant({ participants: {} }, 'watcher', { role: 'agent', bridge: { kind: 'stream' }, keyFile: join(listener, '.rkeychat', 'agent.json') })
  check(!(await active(mac, 'house', AGENT)), `@${AGENT} is not in "house" (nobody answers there)`)
  const s0 = await state(zorin, 'house')
  note(`zorin's line above the field, before: ${JSON.stringify(s0?.silence)}`)
  check(s0?.silence?.why === 'none', 'zorin\'s page says: no agent in this project')

  console.log('\n— 3. zorin starts again: it finds the agent, takes it back under its own key, and signs it in itself')
  await zorin.down(); await zorin.up()
  const back = await until(async () => (await acct(zorin)).agentsFound?.agents.find((a) => a.name === AGENT && a.state === 'back'), 60000)
  check(!!back, `zorin lists @${AGENT} as back${back ? ` (in ${back.project})` : ''}`)
  const watcher = (await acct(zorin)).agentsFound?.agents.find((a) => a.name === 'watcher')
  check(watcher?.state === 'unmatched', `the listener that never spoke is found and left as it is (${watcher?.state})`)
  check(!!await until(() => active(mac, 'house', AGENT)), `the mac has @${AGENT} in "house"`)
  check(!(await active(mac, 'lab', AGENT)), 'and only there: not in "lab", where it never was')
  const zrooms = await zorin.http('GET', '/api/rooms')
  check(zrooms.find((r) => r.name === 'house')?.folder === folder, '"house" on zorin is bound to the agent\'s folder')
  check(existsSync(join(folder, '.rkeychat', 'agent.json')), 'the key file is where it was')
  const n1 = await until(async () => (await acct(mac)).agentNotices?.find((n) => n.agent === AGENT && n.state === 'in'))
  check(!!n1 && n1.by === 'zorin' && n1.seen === false, `the mac is told: @${AGENT} back in ${n1?.project}, signed in by ${n1?.by}`)
  check((await acct(mac)).signers?.find((x) => x.device === 'zorin')?.may === true, 'zorin may sign its agents in (the switch is on)')
  check((await state(zorin, 'house'))?.silence === null, 'zorin\'s page says nothing above the field: an agent answers')
  said(zorin, /\[agents\]|may sign/)

  console.log('\n— 4. the mac\'s Undo: a ban, and zorin cannot sign it in again; Allow again puts it back')
  await mac.http('POST', '/api/agents/notice', { id: n1.id, act: 'undo' })
  check(!!await until(async () => !(await active(mac, 'house', AGENT)) && !(await active(zorin, 'house', AGENT))), 'out on both')
  const s4 = await until(async () => { const s = (await state(zorin, 'house'))?.silence; return s?.why === 'out' ? s : null })
  check(!!s4 && s4.here === false, `zorin's page: taken out by the account, only ${s4?.device} lets it in again`)
  check((await acct(mac)).agentNotices?.find((n) => n.agent === AGENT)?.state === 'out', 'the mac lists it as taken out, with Allow again')
  await mac.http('POST', '/api/agents/notice', { id: n1.id, act: 'allow' })
  check(!!await until(async () => await active(mac, 'house', AGENT) && await active(zorin, 'house', AGENT)), 'allowed: in again on both, with no wait')

  console.log('\n— 5. zorin\'s own Undo, and Bring it back')
  await zorin.http('POST', '/api/agents/back', { agent: AGENT, undo: true })
  check(!!await until(async () => !(await active(mac, 'house', AGENT))), 'zorin took it out, and the mac sees it out')
  check(!(await acct(mac)).agentNotices?.some((n) => n.agent === AGENT), 'nothing for the account to undo')
  const s5 = await until(async () => { const s = (await state(zorin, 'house'))?.silence; return s?.why === 'forgotten' ? s : null })
  check(!!s5, 'zorin\'s page: not running, Bring it back')
  await zorin.http('POST', '/api/agents/back', { agent: AGENT })
  check(!!await until(() => active(mac, 'house', AGENT)), 'brought back: in again')

  console.log('\n— 6. the switch for zorin, on the mac: off takes its agents out, on lets them back')
  await mac.http('POST', '/api/agents/signer', { device: 'zorin', may: false })
  check(!!await until(async () => !(await active(mac, 'house', AGENT)) && !(await active(zorin, 'house', AGENT))), 'off: out on both')
  check((await acct(mac)).signers?.find((x) => x.device === 'zorin')?.may === false, 'the mac lists zorin as switched off')
  await mac.http('POST', '/api/agents/signer', { device: 'zorin', may: true })
  check(!!await until(async () => await active(mac, 'house', AGENT) && await active(zorin, 'house', AGENT)), 'on: in again on both')

  console.log('\n— 7. both start again: everything is where it was, no statement is played twice')
  await zorin.down(); await mac.down(); await mac.up(); await zorin.up()
  await sleep(8000)
  check(await active(mac, 'house', AGENT) && await active(zorin, 'house', AGENT), `@${AGENT} is in "house" on both`)
  check((await acct(zorin)).agentsFound?.agents.find((a) => a.name === AGENT)?.state === 'back', 'and zorin lists it as back')
  said(mac, /could not|was not honoured/)
  said(zorin, /could not|was not honoured/)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
