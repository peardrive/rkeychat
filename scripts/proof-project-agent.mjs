// The proof that a new project gets its agent at once, whatever it is called, and that a project left without one
// gets it (docs/ROADMAP.md, "A new project has its agent at once"). Guy, 2026-12-21: "when I create a project it
// isn't automatically creating an agent, and that should be default ... It should be instant. That's the core purpose
// of this." His project "GT - “Most Crypto Tokens Were Noise and Speculation”" made an agent name of 50 characters;
// a name may have 32; the start was refused on the MacBook, the request spent, and nothing tried again.
//
// Two practice devices and a network of their own on this computer, never the real one (RKEYCHAT_DATA in a temporary
// folder each, scripts/practice-network.mjs). No agent is given a turn: no token is spent.
//
//   node scripts/proof-project-agent.mjs      about a minute; one at a time; not part of npm test
//   KEEP=1 …                                  keep the devices' folders afterwards
//
//   phone   the account is made here: it holds the account key, and makes the projects
//   mac     a computer of the account: the projects' agents start here
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = new URL('..', import.meta.url).pathname
const HERE = mkdtempSync(join(tmpdir(), 'rkc-project-agent-proof-'))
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
  // the same command in another shell: an agent's own (its room and seat in the environment), or some other agent's
  const cliIn = async (extra, ...args) => { try { const r = await run(process.execPath, [bin, ...args], { env: { ...env, ...extra }, cwd: tree, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message)}` } }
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
  return { dir, data: env.RKEYCHAT_DATA, cli, cliIn, http, name, up, down, start, lines, rooms }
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
const LONG = 'GT - “Most Crypto Tokens Were Noise and Speculation”'
const LEFT = 'GT - What Does this all Mean? (New signature scheme)'
const agentsIn = async (dev, room) => ((await state(dev, room))?.participants ?? []).filter((p) => p.role === 'agent' && p.status === 'active').map((p) => p.name)
const silence = async (dev, room) => (await dev.http('GET', `/api/state${q(room)}`)).current?.silence ?? null
const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/
try {
  console.log('\n— 1. the phone makes the account; the mac signs in')
  const phone = await device('phone', 'alice')
  await phone.up()
  note(lastLine(await phone.cli('room', 'create', 'lab')))
  const mac = await device('mac', 'alice')
  await mac.up()
  check(await signIn(phone, mac), 'the mac is signed in')
  check(!!await until(async () => (await mac.rooms()).includes('lab')), 'and holds "lab"')

  console.log('\n— 2. the phone makes a project with a long name: its agent starts on the mac, by itself')
  const t0 = Date.now()
  const made = await phone.http('POST', '/api/projects', { name: LONG, home: 'mac' })
  check(made?.starts?.name === 'mac', 'the project is made on the phone at once, its agent to start on the mac')
  { const s = await silence(phone, LONG); check(s?.why === 'starting' && s.device === 'mac', `the phone says the agent is starting on the mac, not that there is none (${s?.why})`) }
  const seen = await until(async () => { const a = await agentsIn(phone, LONG); return a.length ? a : null }, 90000)
  check(!!seen, `the phone sees the agent in the project ${Math.round((Date.now() - t0) / 1000)} s after it was made`)
  check(seen?.length === 1 && NAME.test(seen[0]) , `one agent, with a name that can be a name: @${seen?.[0]} (${seen?.[0]?.length} characters)`)
  check(mac.lines(/could not start/).length === 0, 'nothing was refused on the mac')
  check(!!await until(async () => (await silence(phone, LONG)) === null), 'and the phone no longer says anything stands in the way')
  check(!!await until(async () => (await silence(mac, LONG)) === null), 'nor the mac')

  console.log('\n— 3. a project left without its agent by the old start gets it at the next start of the mac')
  await mac.down()
  await mac.up({ RKEYCHAT_PRACTICE_OLD_START: '1' })
  await phone.http('POST', '/api/projects', { name: LEFT, home: 'mac' })
  check(!!await until(() => mac.lines(/names are lowercase letters/).length > 0, 60000), 'replayed: the mac refuses the name, as on 2026-12-19 and 2026-12-21')
  check((await agentsIn(phone, LEFT)).length === 0, 'and the project has no agent')
  check((cfgOf(mac).agentsStarted ?? []).includes(cfgOf(mac).rooms.find((r) => r.name === LEFT)?.topic), 'though the mac wrote it down as started')
  { const s = await silence(mac, LEFT); check(s?.why === 'starting' && !!s.error, `the mac says the agent did not start, and why (${s?.error ?? s?.why})`) }
  await mac.down()
  await mac.up()
  const back = await until(async () => { const a = await agentsIn(phone, LEFT); return a.length ? a : null }, 90000)
  check(!!back && NAME.test(back[0]), `after the mac starts again with this version, the project has its agent: @${back?.[0]}`)

  console.log('\n— 4. the phone asks the mac for one more agent, by a long name')
  const asked = await phone.http('POST', '/api/agents/add', { home: 'mac', name: 'A second pair of eyes for the whole of this long project', projects: [LONG] })
  check(NAME.test(asked?.name ?? ''), `the name asked for is one that can be a name: @${asked?.name}`)
  check(!!await until(async () => (await agentsIn(phone, LONG)).includes(asked.name), 90000), 'and it is in the project')

  console.log('\n— 5. an agent taken out stays out; nothing is started twice')
  const first = seen?.[0]
  await phone.http('POST', '/api/members/remove', { room: LONG, name: first })
  check(!!await until(async () => !(await agentsIn(mac, LONG)).includes(first)), `@${first} is taken out of the project`)
  await mac.down(); await phone.down(); await phone.up(); await mac.up()
  await sleep(10000)
  check(!(await agentsIn(mac, LONG)).includes(first), 'and is not started again by the mac at its next start')
  const names = Object.entries(cfgOf(mac).participants).filter(([, p]) => p.role === 'agent').map(([n]) => n)
  check(names.length === 3, `the mac has its three agents, once each: ${names.map((n) => '@' + n).join(', ')}`)
  check(mac.lines(/started here/).length === 3, 'each started once')

  console.log('\n— 6. a new agent starts in Auto and says so once (Guy, 2026-12-24); read after two starts of each device')
  const records = async (dev, room) => (await dev.http('GET', `/api/log${q(room)}&limit=500`)).log ?? []
  const arrivals = async (dev, room, who) => (await records(dev, room)).filter((r) => r.kind === 'control' && r.action === 'seat' && r.agent === who && r.seat?.arrived)
  for (const [room, who] of [[LONG, first], [LONG, asked.name], [LEFT, back?.[0]]]) {
    const onMac = await arrivals(mac, room, who)
    check(onMac.length === 1, `@${who} arrived once in its project, on the mac (${onMac.length})`)
    check(onMac[0]?.seat?.permissionMode === 'auto', `and the line says Auto (${onMac[0]?.seat?.permissionMode})`)
    const onPhone = await until(async () => { const a = await arrivals(phone, room, who); return a.length ? a : null })
    check(onPhone?.length === 1, `the phone holds that one line too (${onPhone?.length ?? 0})`)
  }
  for (const who of [asked.name, back?.[0]]) check(cfgOf(mac).participants[who]?.bridge?.permissionMode === 'auto', `@${who} runs in Auto on the mac`)
  check((await arrivals(mac, 'lab', undefined)).length === 0 && (await records(mac, 'lab')).every((r) => !r.seat?.arrived), 'no such line in a room that got no agent')
  await mac.down(); await mac.up()
  await sleep(8000)
  for (const [room, who] of [[LONG, asked.name], [LEFT, back?.[0]]]) check((await arrivals(mac, room, who)).length === 1, `after one more start of the mac, @${who} still has its one line`)

  console.log('\n— 7. an agent that names no room speaks in its own, under its own name; never in the first one (2026-12-23)')
  const firstRoom = (await mac.http('GET', '/api/rooms'))[0].name
  const [own, me] = firstRoom === LEFT ? [LONG, asked.name] : [LEFT, back?.[0]]
  const topic = cfgOf(mac).rooms.find((r) => r.name === own)?.topic
  const by = async (dev, room, text) => (await records(dev, room)).filter((r) => r.kind === 'msg' && r.text === text).map((r) => r.name)
  note(`the first room on the mac is "${firstRoom}"; the agent @${me} is in another`)
  await mac.cliIn({ RKEYCHAT_ROOM: topic, RKEYCHAT_AS: me }, 'send', 'said in my own shell')
  check((await by(mac, own, 'said in my own shell')).join() === me, 'in its own shell, with no --room and no --as: in its own project, under its own name')
  check((await by(mac, firstRoom, 'said in my own shell')).length === 0, 'and not in the first room')
  await mac.cli('send', '--as', me, 'said with my name only')
  check((await by(mac, own, 'said with my name only')).join() === me, 'with --as alone: the daemon finds its one project')
  check((await by(mac, firstRoom, 'said with my name only')).length === 0, 'and not the first room')
  const refused = await mac.cliIn({ CLAUDECODE: '1' }, 'send', 'said by some agent')
  check(/^ERR[\s\S]*run by an agent, name your room and your seat/.test(refused), 'in another agent\'s shell, with neither: refused, and told what to add')
  const half = await mac.cliIn({ CLAUDECODE: '1' }, 'send', '--room', own, 'said by some agent')
  check(/^ERR[\s\S]*run by an agent/.test(half), 'with the room and no --as: refused too (it would be under the person\'s name)')
  await sleep(1500)
  check((await by(mac, firstRoom, 'said by some agent')).length === 0 && (await by(mac, own, 'said by some agent')).length === 0, 'and nothing was posted anywhere')
  said(mac, /\[project\]|could not/)
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
