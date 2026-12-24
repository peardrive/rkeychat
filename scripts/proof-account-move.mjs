// The proof of moving an account to a new key (docs/moving-the-account-key.md), asked for by Guy on 2026-12-11:
// "build 3 virtual devices, do a normal account creation with one as root, create a bunch of rooms and projects.
// then "lose" the root key, and do the migration ... Without losing any data."
//
// The account key is lost and the account moves to a key another device already holds. Practice devices and a
// network of their own on this computer, never the real one: every device has its own data folder
// (RKEYCHAT_DATA) in a temporary folder, and its own network (scripts/practice-network.mjs).
//
//   node scripts/proof-account-move.mjs        about two and a half minutes; one at a time; not part of npm test
//   UI=0 …                                     the terminal tool instead of the page
//   KEEP=1 …                                   keep the devices' folders and the screenshots afterwards
//
// The page is the bundle the daemon serves: `npm run app:build` after a change to the shell, before this.
//
//   mac     the device the account is made on: it holds the account key          (lost half way)
//   phone   signed in the normal way; makes a project of its own, so it holds a key of its own before the loss
//   zorin   signed in the normal way, with an agent
//   bob     another person, a guest in one project
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, openSync, readFileSync, readdirSync, statSync, renameSync, existsSync, rmdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'
import { personEnv } from '../src/agent-env.js' // a device here is a person's, even when an agent runs this
const run = promisify(execFile)
const tree = process.argv[2] ?? new URL('..', import.meta.url).pathname
// everything the proof makes is in this one folder of its own
const HERE = mkdtempSync(join(tmpdir(), 'rkc-move-proof-'))
console.log(`practice devices in ${HERE}`)
const freePort = () => new Promise((res) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) }) })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const kids = []
const T = Date.now(); const stamp = () => `${String(Math.round((Date.now() - T) / 1000)).padStart(4)}s `
let failed = 0
const check = (ok, what) => { if (!ok) failed++; console.log(stamp() + `${ok ? 'PASS' : 'FAIL'}  ${what}`) }
const note = (what) => console.log(stamp() + `      ${what}`)
const netPort = await freePort()
kids.push(spawn(process.execPath, [join(tree, 'scripts/practice-network.mjs'), String(netPort), String(process.pid)], { stdio: 'ignore' }))
await sleep(800)

async function device (name, human, later = false) {
  const dir = mkdtempSync(join(HERE, `dev-${name}-`))
  mkdirSync(join(dir, 'projects'))
  const port = await freePort()
  const env = { ...personEnv(process.env), RKEYCHAT_DATA: join(dir, 'data'), RKEYCHAT_BOOTSTRAP: `127.0.0.1:${netPort}`, RKEYCHAT_DEBUG: '1', RKEYCHAT_SIGN_IN_GRACE_MS: '20000' }
  mkdirSync(env.RKEYCHAT_DATA)
  const bin = join(tree, 'bin/rkeychat.js')
  const cli = async (...args) => { try { const r = await run(process.execPath, [bin, ...args], { env, cwd: tree, timeout: 120000 }); return r.stdout } catch (e) { return `ERR ${String(e.stderr || e.message).trim().split('\n').pop()}` } }
  const init = () => cli(...['init', '--name', name, ...(human ? ['--human', human] : []), '--port', String(port)])
  await init()
  writeFileSync(join(env.RKEYCHAT_DATA, 'settings.json'), JSON.stringify({ workspace: join(dir, 'projects'), workspaceChosen: true }))
  const logFile = join(dir, 'daemon.log')
  const log = openSync(logFile, 'a')
  let d = null
  const http = async (method, path, payload) => { const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined }); const out = await res.json().catch(() => ({})); if (!res.ok) throw new Error(out.error ?? res.status); return out }
  const up = async () => {
    d = spawn(process.execPath, [bin, 'start'], { env, cwd: tree, stdio: ['ignore', log, log] }); kids.push(d)
    for (let i = 0; i < 120; i++) { try { await http('GET', '/api/rooms'); return true } catch { await sleep(250) } }
    return false
  }
  const down = async () => { const gone = new Promise((r) => d.once('exit', r)); d.kill('SIGTERM'); await gone }
  const start = (...args) => { const p = spawn(process.execPath, [bin, ...args], { env, cwd: tree, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); let out = ''; p.stdout.on('data', (b) => { out += b }); p.stderr.on('data', (b) => { out += b }); const done = new Promise((r) => p.once('exit', (code) => r({ code, out }))); return { done } }
  const lines = (re) => readFileSync(logFile, 'utf8').split('\n').filter((l) => re.test(l))
  const rooms = async () => (await http('GET', '/api/rooms')).map((r) => r.name).sort()
  const data = env.RKEYCHAT_DATA
  if (!later) await up()
  return { dir, data, cli, http, name, human, up, down, start, lines, rooms, env, bin, init, port }
}
const until = async (fn, ms = 45000) => { const end = Date.now() + ms; for (;;) { try { const v = await fn(); if (v) return v } catch {} if (Date.now() > end) return null; await sleep(400) } }
const mask = (s) => String(s).replace(/pearcore:\/\/\S+/g, 'pearcore://…').replace(/[0-9a-zA-Z_-]{40,}/g, '…')
const lastLine = (s) => mask(String(s).trim().split('\n').pop())
const all = (s) => mask(String(s).trim()).split('\n').map((l) => '        | ' + l).join('\n')
const q = (room) => `?room=${encodeURIComponent(room)}`
const people = async (dev, room) => ((await dev.http('GET', `/api/state${q(room)}`)).current?.participants ?? [])
const names = async (dev, room) => (await people(dev, room)).filter((p) => p.status === 'active').map((p) => p.name).sort()
const acct = (dev) => dev.http('GET', '/api/account')
const said = (dev, re, most = 10) => { for (const l of dev.lines(re).slice(-most)) console.log('        | ' + l.replace(/[0-9a-f]{16,}/g, '…').slice(0, 200)) }

async function signIn (host, box, { withAgents = false } = {}) {
  const login = box.start('login')
  const shown = await until(async () => { const v = await box.http('GET', '/api/login/show'); return v.status === 'waiting' ? v : null })
  if (!shown) return false
  await host.cli('device', 'add', shown.code)
  await until(async () => { const v = await box.http('GET', '/api/login/show'); return v.status === 'confirm' ? v : null })
  await box.cli('login', 'confirm')
  const ask = await until(async () => (await host.http('GET', '/api/login/pending')).asking[0])
  if (!ask) return false
  await host.cli('invitations', 'grant', ask.topic.slice(0, 12), ...(withAgents ? ['--with-agents'] : []))
  const end = await Promise.race([login.done, sleep(90000).then(() => null)])
  return end?.code === 0
}
const has = (dev, want, ms = 60000) => until(async () => { const r = await dev.rooms(); return want.every((w) => r.includes(w)) }, ms)

// ---- what a device holds, read from its own store (a practice device: counted, never printed) ----
const storeOf = async (dev, room) => { const r = (await dev.http('GET', '/api/rooms')).find((x) => x.name === room); return r ? join(dev.data, 'rooms', r.topic.slice(0, 16)) : null }
const recordsOf = async (dev, room) => {
  const dir = await storeOf(dev, room); if (!dir || !existsSync(join(dir, 'log.jsonl'))) return null
  const ids = new Set(); const texts = new Set()
  for (const l of readFileSync(join(dir, 'log.jsonl'), 'utf8').split('\n')) { if (!l.trim()) continue; try { const r = JSON.parse(l); if (r.kind === 'msg') { ids.add(r.id); if (r.text) texts.add(r.text) } } catch {} }
  return { ids, texts }
}
const filesOf = async (dev, room) => dev.http('GET', `/api/files${q(room)}`)
const convsOf = async (dev, room) => (await dev.http('GET', `/api/convs${q(room)}`)).map((c) => c.title).sort()
const walk = (root) => { const out = new Map(); const go = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) go(p); else if (e.isFile()) out.set(relative(root, p), statSync(p).size) } }; go(root); return out }
const record = (p) => /^rooms\/[^/]+\/(log\.jsonl|chain[^/]*\.json|blobs\/|files\/[0-9a-f]+$|files\/shared\/)/.test(p)
const engine = (p) => /^(pearcore|pearcore-before-[^/]+|tmp)\//.test(p)
// "add only": nothing this device held is gone, and no record is smaller
function addOnly (dev, before, label) {
  const now = walk(dev.data)
  const gone = []; const smaller = []; const lighter = []
  for (const [p, size] of before) {
    if (engine(p)) continue
    if (!now.has(p)) gone.push(p)
    else if (now.get(p) < size) (record(p) ? smaller : lighter).push(p)
  }
  check(!gone.length && !smaller.length, `${label}: of ${[...before.keys()].filter((p) => !engine(p)).length} files it held, none is gone and no record is smaller${gone.length ? ` — GONE: ${gone.slice(0, 6).join(', ')}` : ''}${smaller.length ? ` — SMALLER: ${smaller.slice(0, 6).join(', ')}` : ''}`)
  if (lighter.length) note(`${label}: rewritten shorter (state files, not records): ${lighter.map((p) => p.replace(/[0-9a-f]{16}/, '…')).slice(0, 8).join(', ')}`)
  return now
}

// what the devices' own logs say about it, counted
const why = (devs) => { for (const d of devs) { const m = new Map(); for (const l of d.lines(/pearcore reject|its rules|\[account\]|couldn't|could not/)) { const k = mask(l.replace(/\(\d+\)/, '(n)').replace(/[0-9a-f]{16,}/g, '…')).slice(0, 160); m.set(k, (m.get(k) ?? 0) + 1) } for (const [k, n] of [...m].slice(-14)) note(`${d.name}: ${n} × ${k}`) } }
// ---- the page a person touches, served by the practice daemon itself (UI=0: the terminal tool instead) ----
const UI = process.env.UI !== '0'
const SHOTS = join(HERE, 'shots'); if (UI) mkdirSync(SHOTS, { recursive: true })
let browser = null
async function pageOf (dev, { narrow = true } = {}) {
  const { chromium } = createRequire(join(tree, 'app/package.json'))('playwright')
  browser ??= await chromium.launch()
  const ctx = await browser.newContext(narrow ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' } : { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${dev.port}/app/`, { waitUntil: 'load' })
  await page.waitForTimeout(2500)
  const shot = (name) => page.screenshot({ path: join(SHOTS, `${name}.png`) }).catch(() => {})
  await shot(`0-${dev.name}-opened-${Date.now() % 100000}`)
  // the Account page: a tab at the bottom on a phone; in a wide window, the person's own line at the foot of the sidebar
  const account = async () => {
    // a notice stays while a pointer rests on it, and the test's pointer rests where it last pressed: a phone has none
    await page.mouse.move(2, 2)
    if (narrow) await page.getByRole('tab', { name: 'Account' }).click()
    else { const me = (await dev.http('GET', '/api/state')).device?.participants?.find((x) => x.role === 'human')?.name; await page.getByText(me, { exact: true }).last().click() }
    await page.getByTestId('account-tree').waitFor({ timeout: 15000 })
  }
  const text = (id) => page.getByTestId(id).innerText()
  return { page, ctx, errors, shot, account, text, close: () => ctx.close() }
}
const takeovers = (dir) => readFileSync(join(dir, 'log.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l) } catch { return {} } }).filter((r) => r.kind === 'control' && r.action === 'takeover')
const sent = new Map() // room -> texts said in it, by anyone
const say = async (dev, room, text, ...more) => { const r = await dev.cli('send', '--room', room, ...more, text); if (r.startsWith('ERR')) return lastLine(r); if (!sent.has(room)) sent.set(room, []); sent.get(room).push(text); return null }
const shared = new Map() // room -> number of files shared in it
const share = async (dev, room, file, kb, text) => {
  const p = join(dev.dir, file); writeFileSync(p, randomBytes(kb * 1024))
  const r = await dev.cli('send', '--room', room, '--file', p, text)
  if (r.startsWith('ERR')) return lastLine(r)
  if (!sent.has(room)) sent.set(room, []); sent.get(room).push(text); shared.set(room, (shared.get(room) ?? 0) + 1); return null
}
// every device in `devs` holds every message said in `room`, and every file shared in it, on its own disk
const inStep = async (devs, room, ms = 90000) => {
  const want = sent.get(room) ?? []; const files = shared.get(room) ?? 0
  const state = async () => { const out = []; for (const d of devs) { const r = await recordsOf(d, room); const f = r ? await filesOf(d, room).catch(() => []) : []; out.push({ name: d.name, msgs: r ? want.filter((t) => r.texts.has(t)).length : -1, files: f.length, local: f.filter((x) => x.local).length }) } return out }
  const ok = await until(async () => { const s = await state(); return s.every((x) => x.msgs === want.length && x.files === files && x.local === files) }, ms)
  const s = await state()
  if (!ok) why(devs)
  check(ok, `"${room}": ${want.length} messages and ${files} file(s), each on its own disk — ${s.map((x) => `${x.name} ${x.msgs}/${want.length} msgs ${x.local}/${files} files`).join(' · ')}`)
  return !!ok
}

try {
  // ------------------------------------------------------------------ 1
  console.log('\n— 1. an account is made on the mac; the phone and zorin sign in the normal way; bob is a guest')
  const mac = await device('mac', 'alice', true)
  note(lastLine(await mac.cli('add', 'hermes')))
  await mac.up()
  for (const r of ['lab', 'atlas', 'garden', 'shared']) { note(lastLine(await mac.cli('room', 'create', r))); await mac.http('POST', '/api/rooms/add', { room: r, name: 'hermes' }) }
  for (const p of ['atlas', 'garden']) { const folder = join(mac.dir, 'projects', p); mkdirSync(folder); await mac.http('POST', '/api/rooms/folder', { room: p, folder }) }
  check((await mac.http('GET', '/api/rooms')).filter((r) => r.folder).length === 2, 'atlas and garden are projects: each bound to a folder on the mac')
  const a0 = await acct(mac)
  check(a0.holdsKey === true, `the mac holds the account key (${lastLine(await mac.cli('account'))})`)

  const phone = await device('phone', 'alice', true)
  note(lastLine(await phone.cli('add', 'nova')))
  await phone.up()
  check(await signIn(mac, phone, { withAgents: true }), 'the phone is signed in, with its agent nova')
  const zorin = await device('zorin', 'alice', true)
  note(lastLine(await zorin.cli('add', 'kimi')))
  await zorin.up()
  check(await signIn(mac, zorin, { withAgents: true }), 'zorin is signed in, with its agent kimi')
  const ALL = ['lab', 'atlas', 'garden', 'shared']
  check(await has(phone, ALL) && await has(zorin, ALL), 'both hold the four projects')

  const bob = await device('bobbook', 'bob')
  const inv = await mac.cli('invite', '--room', 'shared')
  const link = inv.split('\n').map((l) => l.trim()).find((l) => l.startsWith('pearcore://'))
  check(!!link, 'the mac makes an invitation to "shared"')
  const join1 = bob.start('room', 'join', link)
  const ask = await until(async () => (await mac.http('GET', '/api/login/pending')).asking[0], 60000)
  if (ask) await mac.cli('invitations', 'grant', ask.topic.slice(0, 12))
  const j = await Promise.race([join1.done, sleep(90000).then(() => null)])
  check(j?.code === 0 && await has(bob, ['shared']), 'bob joined "shared" by the invitation, once the mac said yes')
  { const dir = await storeOf(bob, 'shared'); const ok = await until(() => existsSync(join(dir, 'chain.json')), 60000)
    check(!!ok, 'and the project reached bob: its member list is on bob\'s disk')
    if (!ok || process.env.STOP === '1') why([mac, phone, zorin, bob])
    if (process.env.STOP === '1') throw new Error('stopped after section 1, as asked') }

  // ------------------------------------------------------------------ 2
  console.log('\n— 2. a bunch of things in them: conversations, messages from every device, agents, files')
  for (const [room, title] of [['lab', 'Experiments'], ['atlas', 'Maps'], ['atlas', 'Budget'], ['garden', 'Spring']]) await mac.cli('convs', 'new', title, '--room', room)
  const cv = async (dev, room, title) => (await dev.http('GET', `/api/convs${q(room)}`)).find((c) => c.title === title)?.conv
  for (const room of ALL) {
    await say(mac, room, `mac in ${room}, before`)
    await say(phone, room, `phone in ${room}, before`)
    await say(zorin, room, `zorin in ${room}, before`)
  }
  await until(async () => cv(phone, 'atlas', 'Maps'), 30000)
  const maps = await cv(phone, 'atlas', 'Maps'); const exp = await cv(zorin, 'lab', 'Experiments')
  check(maps && exp, 'the conversations made on the mac are on the other devices')
  if (maps) await say(phone, 'atlas', 'phone in the Maps conversation', '--conv', maps)
  if (exp) await say(zorin, 'lab', 'zorin in the Experiments conversation', '--conv', exp)
  await say(zorin, 'lab', 'kimi, the agent on zorin, before', '--as', 'kimi')
  await say(phone, 'lab', 'nova, the agent on the phone, before', '--as', 'nova')
  await say(mac, 'lab', 'hermes, the agent on the mac, before', '--as', 'hermes')
  await say(bob, 'shared', 'bob in shared, before')
  check(!(await share(mac, 'atlas', 'survey.bin', 300, 'a file from the mac')), 'the mac shares a file in atlas (300 KB)')
  check(!(await share(phone, 'garden', 'photo.bin', 200, 'a file from the phone')), 'the phone shares a file in garden (200 KB)')
  check(!(await share(zorin, 'lab', 'data.bin', 150, 'a file from zorin')), 'zorin shares a file in lab (150 KB)')
  check(!(await share(mac, 'shared', 'for-bob.bin', 100, 'a file for bob')), 'the mac shares a file in shared (100 KB)')

  console.log('\n— 3. the phone makes a project of its own: it now holds a key of its own')
  note(lastLine(await phone.cli('room', 'create', 'pocket')))
  { const folder = join(phone.dir, 'projects', 'pocket'); mkdirSync(folder); await phone.http('POST', '/api/rooms/folder', { room: 'pocket', folder }) }
  await phone.http('POST', '/api/rooms/add', { room: 'pocket', name: 'nova' })
  await say(phone, 'pocket', 'phone in its own project, before')
  check(!(await say(phone, 'pocket', 'nova in the phone\'s own project, before', '--as', 'nova')), 'its agent nova is in it and speaks')
  const s3 = await phone.http('GET', '/api/state')
  const phoneKey = s3.device.root
  check(!!phoneKey, 'the phone holds a key of its own (made for its own project)')
  const pocketElsewhere = await has(zorin, ['pocket'], 25000)
  note(`the phone's own project ${pocketElsewhere ? 'reached zorin' : 'is on the phone only (a project made on a signed-in device is not given to the account\'s other devices today)'}`)

  console.log('\n— 4. everything is everywhere, before anything goes wrong')
  const devs3 = [mac, phone, zorin]
  for (const room of ['lab', 'atlas', 'garden']) await inStep(devs3, room)
  await inStep([mac, phone, zorin, bob], 'shared')
  const convs0 = {}
  for (const room of ALL) convs0[room] = await convsOf(mac, room)
  const members0 = {}
  for (const room of ALL) members0[room] = await names(mac, room)
  note(`lab: ${members0.lab.join(', ')}   shared: ${members0.shared.join(', ')}`)
  check(['alice', 'hermes', 'kimi', 'nova'].every((n) => members0.lab.includes(n)) && members0.shared.includes('bob'), 'the person, the three agents and bob are where they should be')
  await sleep(21000) // the sign-ins' own settling time

  // ------------------------------------------------------------------ 5
  console.log('\n— 5. the mac loses its config, the way it happened on 2026-12-11')
  await mac.down()
  const before = { phone: walk(phone.data), zorin: walk(zorin.data), bob: walk(bob.data) }
  const sharedAtLoss = new Map(shared)
  writeFileSync(join(mac.data, 'config.json'), JSON.stringify({ deviceName: 'a-test-device', root: null, rooms: [], participants: { alice: { role: 'human' } }, signedInAt: Date.now() }, null, 2))
  if (existsSync(join(mac.data, 'config-kept'))) renameSync(join(mac.data, 'config-kept'), join(mac.dir, 'config-kept-out-of-reach')) // the real one had no kept copy: the gate did not exist yet
  before.mac = walk(mac.data)
  note(`the mac's config is now ${statSync(join(mac.data, 'config.json')).size} bytes: a name, no keys, no projects. Its database, records and folders are untouched`)
  const dead = await Promise.race([mac.start('start').done, sleep(40000).then(() => null)])
  check(dead && dead.code !== 0 && /cannot start this device/.test(dead.out), `the mac refuses to start on it, and says why (${mask(String(dead?.out ?? 'no answer').split('\n').find((l) => /cannot start this device/.test(l)) ?? '').trim().slice(0, 170)})`)
  check(statSync(join(mac.data, 'config.json')).size === before.mac.get('config.json'), 'and that refusal wrote nothing')

  console.log('\n— 6. what still works, and what stopped')
  await say(phone, 'lab', 'phone in lab, while the key is lost')
  await say(zorin, 'lab', 'zorin in lab, while the key is lost')
  await inStep([phone, zorin], 'lab')
  const a6 = await acct(phone)
  check(a6.signedIn && a6.canMove && a6.holder?.name === 'mac' && !a6.holder.here, `the phone: signed in, the account key is on ${a6.holder?.name}, a move is possible from here`)
  const newbie = await device('tablet', 'alice')
  const login6 = newbie.start('login')
  const shown6 = await until(async () => { const v = await newbie.http('GET', '/api/login/show'); return v.status === 'waiting' ? v : null })
  const add6 = await phone.cli('device', 'add', shown6?.code ?? 'x')
  const conf6 = add6.startsWith('ERR') ? null : await until(async () => { const v = await newbie.http('GET', '/api/login/show'); return v.status === 'confirm' ? v : null }, 30000)
  if (conf6) await newbie.cli('login', 'confirm')
  const ask6 = conf6 ? await until(async () => (await phone.http('GET', '/api/login/pending')).asking[0], 30000) : null
  const grant6 = ask6 ? await phone.cli('invitations', 'grant', ask6.topic.slice(0, 12)) : add6
  await sleep(4000)
  const in6 = (await newbie.rooms()).filter((r) => ALL.includes(r))
  const got6 = (await newbie.rooms()).sort()
  check(in6.length === 0, `a new device the phone lets in gets only what the phone owns (${got6.join(', ') || 'nothing'}): the four projects under the lost key stay closed to it, nobody holds the pen (${lastLine(grant6).slice(0, 110)})`)
  await newbie.cli('login', 'cancel'); await Promise.race([login6.done, sleep(5000)])

  // ------------------------------------------------------------------ 7
  console.log('\n— 7. the move, on the phone: its own key becomes the account key (zorin is off; one project cannot be written)')
  await zorin.down()
  const plan = await phone.cli('account', 'move', 'plan'); console.log(all(plan))
  const planned = await phone.http('GET', '/api/account/move/plan')
  check(planned.newKey === phoneKey, 'the plan names the key the phone already holds (no new key is made)')
  check(planned.owned === 4, `it would carry ${planned.owned} projects, ${planned.conversations} conversations, ${planned.files} files`)
  const wrong = await phone.cli('account', 'move', 'start', '--retire', 'zorin')
  check(wrong.startsWith('ERR'), `the name of a device that does not hold the key is refused (${lastLine(wrong).slice(0, 110)})`)
  // atlas cannot be written: where its new member list would go, something is in the way
  const atlasDir = await storeOf(phone, 'atlas'); const gardenDir = await storeOf(phone, 'garden')
  const inTheWay = join(atlasDir, `chain-${phoneKey.split(':')[1].slice(0, 16)}.json`)
  mkdirSync(inTheWay)
  const t7 = Date.now()
  if (UI) {
    const ui = await pageOf(phone)
    await ui.account(); await ui.shot('7a-phone-account-before')
    check(/mac/i.test(await ui.text('tree-root')), 'the page: the phone has a project of its own, and still shows the account key on the mac')
    await ui.page.getByRole('button', { name: 'More for the account key' }).click()
    await ui.page.getByRole('menuitem', { name: 'This key is lost…' }).click()
    await ui.page.getByTestId('move-step-0').waitFor({ timeout: 8000 })
    await ui.page.getByText("I don't have them").click()
    await ui.page.getByTestId('move-next').click(); await ui.page.getByTestId('move-step-1').waitFor()
    await ui.shot('7b-phone-step-2')
    await ui.page.getByTestId('move-next').click(); await ui.page.getByTestId('move-step-2').waitFor()
    const carried = await ui.text('move-carried'); await ui.shot('7c-phone-step-3')
    check(/4\s+projects you own/.test(carried), `the page counts what the move carries from the daemon: ${carried.replace(/\s+/g, ' ').slice(0, 90)}`)
    await ui.page.getByTestId('move-next').click(); await ui.page.getByTestId('move-step-3').waitFor()
    const keys = await ui.text('key-change')
    check(keys.includes(phoneKey.split(':')[1].slice(0, 6)) && /mac/i.test(keys) && /this device/i.test(keys), 'the last step shows both keys: the old one on the mac, the new one on this device')
    await ui.page.getByTestId('move-typed').fill('zorin'); await ui.page.waitForTimeout(5800)
    check(await ui.page.getByTestId('move-yes').isDisabled(), 'the wrong name typed: no yes, even after the wait')
    await ui.page.getByTestId('move-typed').fill('MAC'); await ui.shot('7d-phone-step-4')
    await ui.page.getByTestId('move-yes').click()
    await ui.page.getByTestId('move-status').waitFor({ timeout: 180000 })
    await ui.page.waitForTimeout(1500); await ui.shot('7e-phone-moved')
    check(/1 project still on the old key/.test(await ui.text('move-left').catch(() => '')), 'the page says it: 1 project still on the old key, nothing lost')
    check(ui.errors.length === 0, `no error on the page${ui.errors.length ? `: ${ui.errors.join(' | ').slice(0, 200)}` : ''}`)
    await ui.close()
  } else {
    const moved = await phone.cli('account', 'move', 'start', '--retire', 'mac'); console.log(all(moved))
    check(!moved.startsWith('ERR'), 'the move is made')
  }
  note(`the move took ${Math.round((Date.now() - t7) / 1000)} s`)
  let a7 = await acct(phone)
  check(a7.move?.here === 'made' && a7.move.newKey === phoneKey, 'the phone holds the account key, and it is the key it had')
  check(a7.move?.projects?.owned === 3 && a7.move.projects.left === 1, `three projects moved; one is still on the old key (owned ${a7.move?.projects?.owned}, left ${a7.move?.projects?.left})`)
  const at7 = (await phone.http('GET', '/api/rooms')).find((r) => r.name === 'atlas')
  const r7 = await recordsOf(phone, 'atlas')
  check(at7 && !at7.owner && sent.get('atlas').every((t) => r7.texts.has(t)) && !readdirSync(atlasDir).some((n) => /^chain-.*\.json$/.test(n) && statSync(join(atlasDir, n)).isFile()), 'atlas is as it was: on the old key, every message there, no new member list')
  said(phone, /\[account\]/, 6)

  console.log('\n— 7b. the phone stops before the move of garden was said to anybody; started again, it says it, and takes the project that was left')
  const told0 = takeovers(gardenDir)
  check(told0.length === 1, 'garden holds the record that says the move, once')
  await phone.down()
  // the state a stop between "the move is on this device's disk" and "it is said" leaves: the record is not there
  const log7 = join(gardenDir, 'log.jsonl')
  writeFileSync(log7, readFileSync(log7, 'utf8').split('\n').filter((l) => !l.includes(told0[0]?.id ?? '\u0000')).join('\n'))
  check(takeovers(gardenDir).length === 0, 'the record is taken out of the phone\'s garden (a practice device), as if the phone had been stopped just before it')
  rmdirSync(inTheWay)
  check(await phone.up() && await has(phone, ALL), 'the phone is started again')
  const told1 = await until(() => { const t = takeovers(gardenDir); return t.length === 1 ? t : null }, 30000)
  check(told1 && told1[0].id !== told0[0]?.id && told1[0].move?.statement?.sig === told0[0]?.move?.statement?.sig, 'started again, the phone says garden\'s move itself: a new record, the same signed statement')
  check(takeovers(await storeOf(phone, 'lab')).length === 1, 'and a project whose move was said is not said twice')
  if (UI) {
    const ui = await pageOf(phone)
    await ui.account(); await ui.page.getByTestId('move-left').waitFor({ timeout: 15000 }); await ui.shot('7f-phone-one-left')
    await ui.page.getByTestId('move-left-go').click()
    await ui.page.getByTestId('move-left').waitFor({ state: 'detached', timeout: 180000 })
    await ui.page.waitForTimeout(1500); await ui.shot('7g-phone-all-moved')
    const tree = await ui.text('account-tree')
    check(/phone/i.test(await ui.text('tree-root').catch(() => tree)) && /mac[\s\S]*retired/i.test(await ui.text('tree-retired').catch(() => '')), 'the page: the phone at the top of the tree, the mac\'s key shown as retired')
    check(ui.errors.length === 0, `no error on the page${ui.errors.length ? `: ${ui.errors.join(' | ').slice(0, 200)}` : ''}`)
    await ui.close()
  } else {
    console.log(all(await phone.cli('account', 'move', 'start', '--retire', 'mac')))
  }
  a7 = await acct(phone)
  check(a7.holdsKey && a7.move?.projects?.owned === 4 && !a7.move.projects.left, `"Move it too" took atlas: four projects on the new key, none left (owned ${a7.move?.projects?.owned}, left ${a7.move?.projects?.left ?? 0})`)
  const own7 = (await phone.http('GET', '/api/rooms')).filter((r) => r.owner).map((r) => r.name).sort()
  check(ALL.every((r) => own7.includes(r)), `the phone owns: ${own7.join(', ')}`)
  for (const room of ALL) {
    const r = await recordsOf(phone, room); const want = sent.get(room)
    const f = await filesOf(phone, room)
    check(r && want.every((t) => r.texts.has(t)) && f.length === shared.get(room) && f.every((x) => x.local) && JSON.stringify(await convsOf(phone, room)) === JSON.stringify(convs0[room]), `"${room}" on the phone after the move: ${want.length} messages, ${f.length} file(s), ${convs0[room].length} conversation(s), all there`)
  }
  const n7 = await people(phone, 'lab')
  note(`lab, as the phone lists it: ${n7.map((p) => `${p.name}:${p.status}`).join(', ')}`)
  check((await names(phone, 'lab')).includes('nova'), 'nova, the agent on the phone, came along at once')
  check(!(await say(phone, 'lab', 'phone in lab, right after the move')), 'the phone speaks in lab under the new list')

  console.log('\n— 8. zorin is asked "was this you?", and follows, with its agent')
  check(await zorin.up() && await has(zorin, ALL), 'zorin is switched on again (it was off while the move was made)')
  const a8 = await until(async () => { const a = await acct(zorin); return a.move?.here === 'asked' ? a : null }, 120000)
  check(a8, `zorin is asked (${lastLine(await zorin.cli('account'))})`)
  check(a8?.move?.code === a7.move?.code && a8?.move?.newKey === phoneKey, `the six digits are the same on both screens (${a7.move?.code})`)
  const lists8 = async () => readdirSync(await storeOf(zorin, 'lab')).filter((n) => /^chain-.*\.json$/.test(n)).length
  check(await lists8() === 0 && !(await zorin.http('GET', '/api/rooms')).some((r) => r.owner), 'until it answers, zorin stays where it was: it has not taken the new member list')
  const t8 = Date.now()
  if (UI) {
    const ui = await pageOf(zorin, { narrow: false })
    await ui.page.getByTestId('was-this-you').waitFor({ timeout: 20000 }); await ui.shot('8a-zorin-was-this-you')
    check((await ui.text('key-code')).replace(/\D/g, '') === a7.move?.code, 'the page on zorin opens the question by itself, with the same six digits')
    check(await ui.page.getByTestId('was-this-you-yes').isDisabled(), 'no yes before the digits are compared')
    await ui.page.getByTestId('was-this-you-same').click()
    await ui.page.getByTestId('was-this-you-yes').click()
    await ui.page.getByTestId('was-this-you').waitFor({ state: 'detached', timeout: 60000 })
    await ui.page.waitForTimeout(1500); await ui.account(); await ui.shot('8b-zorin-followed')
    check(ui.errors.length === 0, `no error on the page${ui.errors.length ? `: ${ui.errors.join(' | ').slice(0, 200)}` : ''}`)
    await ui.close()
  } else console.log(all(await zorin.cli('account', 'move', 'answer', '--follow')))
  const f8 = await until(async () => { const a = await acct(zorin); return a.move?.here === 'followed' ? a : null }, 120000)
  check(f8, `zorin followed (${Math.round((Date.now() - t8) / 1000)} s)`)
  check(await until(async () => await lists8() === 1, 60000), 'and now holds the new member list beside the old one, which is kept')
  const d8 = await until(async () => { const a = await acct(phone); return a.move?.devices?.find((d) => d.name === 'zorin')?.state === 'moved' ? a : null }, 90000)
  check(d8, 'the phone sees zorin as followed')
  const k8 = await until(async () => (await names(phone, 'lab')).includes('kimi') && (await names(phone, 'atlas')).includes('kimi'), 60000)
  check(k8, `kimi, the agent on zorin, is in the new lists (lab: ${(await names(phone, 'lab')).join(', ')})`)
  await say(zorin, 'lab', 'zorin in lab, after following')
  await say(zorin, 'lab', 'kimi in lab, after following', '--as', 'kimi')
  await say(phone, 'atlas', 'phone in atlas, after the move')
  if (maps) await say(zorin, 'atlas', 'zorin in the Maps conversation, after following', '--conv', maps)
  await share(phone, 'garden', 'after.bin', 120, 'a file from the phone, after the move')
  await share(zorin, 'atlas', 'after-z.bin', 90, 'a file from zorin, after following')
  for (const room of ['lab', 'atlas', 'garden']) await inStep([phone, zorin], room)
  note('zorin\'s log:'); said(zorin, /\[account\]/)
  note('the phone\'s log:'); said(phone, /\[account\]/)

  console.log('\n— 9. bob: the new key waits for his verification')
  await say(phone, 'shared', 'phone in shared, after the move')
  // a device only the new key vouches for: the tablet, signed in by the phone now
  check(await signIn(phone, newbie), 'add: a device that never was in the account (tablet) is signed in by the phone, under the new key')
  check(await has(newbie, ALL, 90000), 'and holds the four projects')
  await say(newbie, 'shared', 'tablet in shared, known to the new key only')
  await inStep([phone, zorin, newbie], 'shared')
  const lists9 = async () => readdirSync(await storeOf(bob, 'shared')).filter((n) => /^chain-.*\.json$/.test(n)).length
  const c9 = await until(async () => { const a = await acct(bob); return a.changes?.find((c) => c.who === 'alice' && c.state === 'held') }, 90000)
  check(c9, `bob is told: ${lastLine(await bob.cli('account')).slice(0, 170)}`)
  check(c9?.code === a7.move?.code, 'bob reads the same six digits')
  const w9 = (await acct(phone)).move?.people?.find((p) => p.name === 'bob')
  check(w9?.state === 'waiting', `the phone lists bob as ${w9?.state === 'waiting' ? 'waiting for verification' : w9?.state}`)
  const r9 = await recordsOf(bob, 'shared')
  check(r9?.texts.has('phone in shared, after the move'), 'bob goes on hearing the devices he already knew: the phone was in the list he trusts, and still is')
  check(!r9?.texts.has('tablet in shared, known to the new key only') && await lists9() === 0, 'until he verifies, bob takes nothing that only the new key vouches for: not its member list, not the device it signed in')
  if (UI) {
    const ui = await pageOf(bob)
    await ui.page.getByTestId('verify-key').waitFor({ timeout: 20000 }); await ui.shot('9a-bob-asked')
    check(/@alice is changing their account key/.test(await ui.page.getByRole('dialog').first().innerText()), 'the page on bob\'s device opens the question by itself: @alice is changing their account key')
    await ui.page.getByTestId('verify-code').click(); await ui.page.getByTestId('verify-call').click()
    check(/strong/i.test(await ui.text('verify-strength')), 'the code and a call ticked: strong'); await ui.shot('9b-bob-ticked')
    await ui.page.getByTestId('verify-allow').click()
    await ui.page.getByTestId('verify-key').waitFor({ state: 'detached', timeout: 60000 })
    await ui.page.waitForTimeout(1500); await ui.account(); await ui.shot('9c-bob-approved')
    check(/approved the new key/.test(await ui.text('key-changes').catch(() => '')), 'bob\'s Account page lists it: approved the new key')
    check(ui.errors.length === 0, `no error on the page${ui.errors.length ? `: ${ui.errors.join(' | ').slice(0, 200)}` : ''}`)
    await ui.close()
  } else console.log(all(await bob.cli('account', 'key-change', 'alice', '--allow', '--proofs', 'code,call')))
  const v9 = await until(async () => (await acct(phone)).move?.people?.find((p) => p.name === 'bob' && p.state === 'allowed'), 120000)
  check(v9, `the phone lists bob as verified${v9?.proofs?.length ? ` (${v9.proofs.join(', ')})` : ''}`)
  await say(bob, 'shared', 'bob in shared, after verifying')
  await say(zorin, 'shared', 'zorin in shared, after bob verified')
  await inStep([phone, zorin, bob, newbie], 'shared')
  check((await recordsOf(bob, 'shared'))?.texts.has('tablet in shared, known to the new key only') && await lists9() === 1, 'once he has verified, bob holds the new member list beside the old one and gets what the tablet said while he was deciding')

  console.log('\n— 10. the mac comes back as a new device')
  const back = await mac.init(); console.log(all(back))
  check(!back.startsWith('ERR'), 'rkeychat init, on the folder with the broken config, starts it again as a new device')
  const aside = readdirSync(mac.data).filter((n) => n.startsWith('pearcore-before-'))
  check(aside.length === 1 && existsSync(join(mac.data, 'rooms')), `the old database is moved aside and kept (${aside[0]?.replace(/\d{6,}/, '…')}), the records stay`)
  note(lastLine(await mac.cli('add', 'hermes')))
  check(await mac.up(), 'the mac starts')
  const a10 = await acct(mac)
  check(a10.before?.records >= 4 && !a10.signedIn, `it says what it still has: the records of ${a10.before?.records} projects (${lastLine(await mac.cli('account')).slice(0, 150)})`)
  check(await signIn(phone, mac, { withAgents: true }), 'the mac signs in the normal way: it shows the code, the phone answers')
  check(await has(mac, ALL, 90000), 'it holds the four projects again')
  const f10 = await until(async () => { const a = await acct(mac); return a.found?.projects?.length >= 4 ? a.found : null }, 60000)
  check(f10, `it finds what it had: ${(f10?.projects ?? []).map((p) => `${p.name} ${p.here}/${p.files} files`).join(' · ')}`)
  check((f10?.projects ?? []).every((p) => p.here >= 1 && p.here >= sharedAtLoss.get(p.name)), 'every file it had before the loss is counted as here, before anything is fetched')
  for (const room of ALL) await inStep([mac, phone, zorin], room, 150000)
  { // nothing is fetched twice: the only new files in the mac's stores are the ones shared since the loss
    const isFile = (p) => /^rooms\/[^/]+\/files\/(shared\/)?[0-9a-f]+\/[^/]+$/.test(p)
    const now10 = walk(mac.data)
    const fresh = [...now10.keys()].filter((p) => isFile(p) && !before.mac.has(p))
    const since = ALL.reduce((n, r) => n + (shared.get(r) ?? 0) - (sharedAtLoss.get(r) ?? 0), 0)
    const kept = [...before.mac.keys()].filter(isFile)
    check(fresh.length === since && kept.every((p) => now10.get(p) === before.mac.get(p)), `nothing is fetched twice: ${since} file(s) were shared since the loss and ${fresh.length} arrived; the ${kept.length} it already held are the same files`)
  }
  await say(mac, 'lab', 'mac in lab, back as a new device')
  await say(mac, 'lab', 'hermes in lab, with a new key', '--as', 'hermes')
  await inStep([mac, phone, zorin], 'lab')
  const n10 = await people(phone, 'lab')
  note(`lab, as the phone lists it: ${n10.map((p) => `${p.name}:${p.status}`).join(', ')}`)
  { const folder = join(mac.dir, 'projects', 'atlas'); const r = await mac.http('POST', '/api/rooms/folder', { room: 'atlas', folder }).catch((e) => ({ error: e.message })); check(!r.error, `atlas is bound to its folder on the mac again, by hand${r.error ? ` (${r.error})` : ''}`) }
  note('the mac\'s log:'); said(mac, /\[account\]|\[login\]/, 8)

  console.log('\n— 11. nothing is lost: every device, every project')
  for (const room of ALL) {
    const titles = []; for (const d of [mac, phone, zorin]) titles.push(JSON.stringify(await convsOf(d, room)))
    check(titles.every((t) => t === titles[0]) && convs0[room].every((t) => JSON.parse(titles[0]).includes(t)), `"${room}": the same ${JSON.parse(titles[0]).length} conversation(s) on the mac, the phone and zorin`)
    const sets = []; for (const d of [mac, phone, zorin]) sets.push((await recordsOf(d, room))?.ids ?? new Set())
    const same = sets.every((s) => s.size === sets[0].size && [...s].every((id) => sets[0].has(id)))
    check(same, `"${room}": the same ${sets[0].size} message records on the three (${sets.map((s) => s.size).join(', ')})`)
  }
  for (const n of ['alice', 'nova', 'kimi', 'hermes']) check((await names(phone, 'lab')).includes(n) && (await names(zorin, 'lab')).includes(n) && (await names(mac, 'lab')).includes(n), `${n} is in lab on every device`)
  check((await names(phone, 'shared')).includes('bob'), 'bob is in shared')
  addOnly(phone, before.phone, 'the phone'); addOnly(zorin, before.zorin, 'zorin'); addOnly(bob, before.bob, 'bob')
  addOnly(mac, before.mac, 'the mac (since the loss)')
  { const n = [...before.mac.keys()].filter((p) => p.startsWith('pearcore/')).length; const m = [...walk(mac.data).keys()].filter((p) => p.startsWith(aside[0] + '/')).length; check(m >= n, `the mac's old database: ${n} files before, ${m} in the folder moved aside`) }

  console.log('\n— 12. the new key can add and remove')
  for (const room of ALL) await inStep([newbie], room, 150000) // the tablet, added in section 9, has all of it
  const rm = await phone.cli('remove', 'bob', '--room', 'shared'); console.log(all(rm))
  check(!rm.startsWith('ERR') && await until(async () => !(await names(phone, 'shared')).includes('bob'), 20000), 'remove: bob is put out of shared by the phone')
  const e12 = await bob.cli('send', '--room', 'shared', 'bob, while removed')
  await sleep(6000)
  check(e12.startsWith('ERR') || !(await recordsOf(phone, 'shared'))?.texts.has('bob, while removed'), 'what bob says now is not accepted')
  const ab = await phone.cli('add-back', 'bob', '--room', 'shared'); console.log(all(ab))
  check(!ab.startsWith('ERR') && await until(async () => (await names(phone, 'shared')).includes('bob'), 20000), 'and added back, with no wait')
  const heard = await until(async () => { await bob.cli('send', '--room', 'shared', 'bob, back again'); return (await recordsOf(phone, 'shared'))?.texts.has('bob, back again') }, 90000)
  check(heard, 'bob is heard again')
  const rmd = await phone.cli('device', 'remove', 'tablet'); console.log(all(rmd))
  check(!rmd.startsWith('ERR') && await until(async () => (await acct(newbie)).signedIn === false, 60000), 'remove: the tablet is taken out of the account by the phone, and learns it')

  console.log('\n— 13. the old key turns up')
  note('not run here: the mac\'s old key no longer exists on these devices. The alarm is tested in a real room in test/account-move.test.js (the lost device speaks; the old key signs after the move; a member that has not followed raises nothing)')
} catch (err) {
  failed++; console.log(stamp() + 'STOPPED  ' + mask(err?.stack ?? err))
} finally {
  await browser?.close().catch(() => {})
  for (const k of kids) { try { k.kill('SIGTERM') } catch {} }
}
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL CHECKS PASSED')
if (failed || process.env.KEEP) console.log(`kept: ${HERE}`)
else { await sleep(500); rmSync(HERE, { recursive: true, force: true }) }
process.exit(failed ? 1 : 0)
