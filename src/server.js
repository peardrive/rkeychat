// Local-only HTTP API, live event stream, and the GUI. Binds 127.0.0.1.
// Everything room-scoped takes `room` (topic or name); it defaults to the first room.

import { createServer } from 'node:http'
import { cleanPlaces, placeOptions } from './places.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { loadGlossary, saveGlossary, applyGlossary, applyFor, glossaryFor, learn, loadSettings, saveSettings } from './glossary.js'
import { sttAvailable, MODELS } from './stt.js'
import { transcribe, canTranscribe } from './transcribe.js'
import { attachLive } from './live.js'
import { isRemote, authorized, newPairToken, redeem, sessions, revokeSession, tailscaleInfo, enableServe, remoteURL } from './remote.js'
import QRCode from 'qrcode'
import { saveConfig } from './config.js'
import { seatName } from './project-requests.js'
import { dataDir } from './config.js'
import { describeProviders, checkPermissionMode, checkAutoLimit, checkProviderName, PROVIDER_PRESETS } from './seat-settings.js'
import { ClaudeLogin } from './claude-login.js'
import { Updates } from './updates.js'
import { runningInfo } from './version.js'
import { MAX_BLOB, mimeOf } from './room.js'
import { MAIN, isConvId } from './proto.js'
import { existsSync, statSync } from 'node:fs'
import { resolve as resolvePath, normalize, basename } from 'node:path'
import { FEED_PAGE } from './feed-window.js'
import { DebugNotes } from './debug-notes.js'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { folderFor } from './grants.js'
import { DOWNLOAD_MODES, isSource, latestSources, sourceRel } from './file-keep.js'
import { isTopKey } from './device-signs.js'
import { handOver } from './file-handover.js'
import { listCost } from './list-cost.js'
import { fastVerifyState } from './fast-verify.js'
import { sealCounts } from './list-seal.js'
import { sigCounts } from 'rkey'

// A bundled app has no src/ui on disk: it writes the UI out at boot and points here.
const UI = process.env.RKEYCHAT_UI || join(dirname(fileURLToPath(import.meta.url)), 'ui', 'index.html')
// the new shell's build (app/dist), served at /app/
const APP_DIR = resolvePath(process.env.RKEYCHAT_APP || join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'dist'))
// The steps of a debug note, as JSON. Its recording does not come this way any more (POST /api/debug/note-audio
// streams it, any length); this bound is only for a page older than that, which sends the audio here in base64.
// (2026-12-04: this route took MAX_BLOB, one pearcore message's size, which has nothing to do with a note's files;
// Guy's 8-minute note became ~10 MB of base64, was refused, and was lost.)
export const MAX_NOTE_BODY = 256 * 1024 * 1024
async function rawBody (req, limit = MAX_BLOB) {
  const chunks = []; let n = 0
  for await (const c of req) { n += c.length; if (n > limit) { const e = new Error('too large'); e.status = 413; throw e } chunks.push(c) }
  return Buffer.concat(chunks)
}

const EXT = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/aac': 'aac' }
const extFor = (mime) => EXT[String(mime).split(';')[0].trim()] ?? 'bin'

async function body (req) {
  let data = ''
  for await (const chunk of req) data += chunk
  return data ? JSON.parse(data) : {}
}

const PAIR_PAGE = (msg) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>rkeychat</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#ececf1;font:15px -apple-system,sans-serif;padding:24px;text-align:center">
<div><div style="font-weight:650;margin-bottom:10px">rkeychat</div><div style="color:#a3a5b0;max-width:320px;line-height:1.5">${msg}</div></div>`

const serializeBudget = (b) => ({
  paused: b.paused, unlimited: b.unlimited, until: b.until, rounds: b.rounds, limit: b.limit, used: b.used,
  remaining: b.remaining === Infinity ? null : b.remaining, agents: b.agents
})

// The seats (agents) of this room: the ones hosted on this device, with how each is driven and its settings
// (seat-settings.js, from config), then the ones other devices host, as their hosts last described them in a
// 'seat' control (so a phone's bot profile shows and changes the Mac's seat).
const seatsOf = (room, cfg) => {
  const providers = describeProviders(cfg?.providers).map(({ name, hasToken }) => ({ name, hasToken }))
  const local = Object.entries(cfg?.participants ?? {}).filter(([name, p]) => p.role === 'agent' && room.local[name] && room.state?.isActive(room.local[name].signer.ref))
    .map(([name, p]) => ({
      name, bridge: p.bridge?.kind ?? 'stream', via: p.bridge?.kind === 'claude' ? (p.bridge.via ?? 'cli') : null, dir: p.bridge?.dir ?? null,
      ...(p.bridge?.kind === 'claude' ? { permissionMode: p.bridge.permissionMode ?? 'acceptEdits', auto: p.bridge.permissionMode === 'auto' ? (p.bridge.auto ?? null) : null, model: p.bridge.model ?? null, provider: p.bridge.provider ?? null, askMinutes: p.bridge.askMinutes ?? null, providers } : {})
    }))
  const here = new Set(local.map((s) => s.name))
  return [...local, ...room.seatsFromLog().filter((s) => !here.has(s.name)).map(({ ts, ...s }) => s)]
}

// `conv`: the conversation whose feed page the snapshot carries (default: the room's main one).
// `silence`: why nobody answers here (App.silenceOf), when the caller can say; a snapshot without it says nothing of it.
export function roomSnapshot (room, { conv = MAIN, cfg, silence = null } = {}) {
  const participants = room.participantsList()
  const newest = room.page({ limit: FEED_PAGE, conv }) ?? { log: [], hasOlder: false }
  return {
    name: room.cfg.name,
    topic: room.topic,
    closed: (() => { const c = room.closedBy(); return c ? { by: c.name, device: c.device || null, ts: c.ts } : null })(),
    owner: room.isOwner,
    // this device's human key is one of the owner's own (the root, or enrolled directly under it): it may answer
    // an agent's ask and write the other account-gated controls. True on the owner's phone too; `owner` is not.
    ownerDevice: (() => { const h = Object.entries(cfg?.participants ?? {}).find(([, p]) => p.role === 'human')?.[0]; const p = h ? room.local[h] : null; return !!(p && room.isOwnerKey(p.signer.ref)) })(),
    root: room.cfg.root,
    admitted: !!room.chain,
    // projects and conversations (docs/projects-api.md)
    folder: room.cfg.folder ?? null,
    app: room.appInfo(),
    convs: room.conversations(),
    conv,
    seats: seatsOf(room, cfg),
    autoCap: room.autoCap(), // the most Auto a seat gets in this room: { minutes, turns } or null
    participants,
    // the people let in by an invitation, and whether the owner lets each wake the agents (room.mayWake);
    // `canWake`: whether this device's person may (false only for a guest the owner has not allowed)
    guests: (() => { const allowed = room.allowed(); return Object.fromEntries(participants.filter((p) => p.role === 'human' && p.status === 'active' && room.isGuest(p.name)).map((p) => [p.name, { wake: !!allowed[p.name] }])) })(),
    canWake: (() => { const h = Object.entries(cfg?.participants ?? {}).find(([, p]) => p.role === 'human')?.[0]; return !h || !room.isGuest(h) || !!room.allowed()[h] })(),
    members: room.members(),
    // who is no longer here (removed by the owner, or left), who of them the owner removed from every room, the
    // devices that would not follow an "add back" yet, and whether this device itself is behind a newer record
    gone: room.gone().map((g) => ({ ...g, keys: undefined, everywhere: (cfg?.removedEverywhere ?? []).some((e) => g.keys.some((k) => e.keys.includes(k))) })),
    olderDevices: room.isOwner ? room.olderDevices() : [],
    newerRules: room.newerRules ?? null,
    budget: serializeBudget(room.budget()),
    reactions: room.reactions(),
    style: room.style(),
    charter: room.charter(),
    spend: room.spend(),
    overBudget: Object.fromEntries(participants.filter((p) => p.role === 'agent').map((p) => [p.name, room.overBudget(p.name)]).filter(([, v]) => v)),
    connections: room.connections(),
    // the newest page of the feed; the page asks GET /api/log for the rest as the reader scrolls
    log: newest.log,
    hasOlder: newest.hasOlder,
    // the steps of this conversation over that page (the newest 300): a page that opens it mid-turn, or after being
    // away, sees what the agent is doing instead of nothing until the answer comes
    activity: (() => { const from = newest.log[0]?.ts ?? 0; return room.activityFor(null, 2000).filter((r) => r.conv === conv && r.ts >= from).slice(-300) })(),
    ...(silence ? { silence: silence(room.topic) } : {})
  }
}

export function serve ({ app }) {
  const { cfg, device } = app
  // why nobody answers in a project (piece 3): this computer's Claude login is one of the reasons, as last heard
  let claudeHeld = null
  const silence = (topic) => { try { return app.silenceOf?.(topic, { signedOut: () => claudeHeld?.available !== false && claudeHeld?.loggedIn === false }) ?? null } catch { return null } }
  const snapshot = (room, conv = MAIN) => roomSnapshot(room, { conv, cfg, silence })
  const sse = new Set()
  // Long-lived responses (event stream, agent wait): a write after the client has
  // gone must never throw. On Bare's HTTP server it surfaces as an 'error' event
  // that, unhandled, aborts the whole process; Node just drops it.
  const streamer = (res, cleanup) => {
    let gone = false
    const done = () => { if (gone) return; gone = true; try { cleanup() } catch {} }
    res.on('close', done); res.on('error', done); res.on('finish', done)
    return (data) => { if (gone) return false; try { return res.write(data) } catch { done(); return false } }
  }
  // `data` may be a function: it is only called when a page is listening, so the daemon builds no
  // snapshots while nobody has the UI open (the usual case for an agent machine).
  const push = (event, data) => {
    if (!sse.size) return
    const frame = `event: ${event}\ndata: ${JSON.stringify(typeof data === 'function' ? data() : data)}\n\n`
    for (const w of sse) w(frame)
  }
  // The heavy, whole-state events come in bursts (an agent at work emits a step every few hundred ms, and each
  // one marks the room changed). Send the latest state once per burst instead of once per step: the page only
  // ever shows the newest one anyway.
  const COALESCE_MS = 250
  const pending = new Map() // key -> timer
  const pushSoon = (key, event, data) => {
    if (!sse.size || pending.has(key)) return
    pending.set(key, setTimeout(() => { pending.delete(key); push(event, data) }, COALESCE_MS))
  }
  const pushRooms = () => pushSoon('rooms', 'rooms', () => app.list())

  const wire = ({ room }) => {
    const t = room.topic
    const pushRoom = () => pushSoon(`room:${t}`, 'room', () => snapshot(room))
    room.on('record', (rec) => {
      if (rec.kind === 'react') return push('reactions', () => ({ topic: t, reactions: room.reactions() }))
      // a removal: the page empties that message wherever it is in the window it holds, which the newest page
      // in a room snapshot would not reach
      if (rec.kind === 'redact' && rec.target) push('redact', { topic: t, id: rec.target, by: rec.name, ts: rec.ts })
      if (rec.kind === 'redact' || rec.kind === 'invite') return pushRoom()
      if (rec.kind === 'control' && (rec.action === 'seat' || rec.action === 'auto')) pushRoom() // the snapshot's seat rows and auto cap follow the record
      push('record', () => ({ topic: t, rec: room.decorate(rec), budget: serializeBudget(room.budget()) }))
      pushRooms()
    })
    room.on('changed', pushRoom)
    // the conversation list: titles, last message, counts, who is thinking where
    const pushConvs = () => pushSoon(`convs:${t}`, 'convs', () => ({ topic: t, convs: room.conversations() }))
    room.on('record', (rec) => { if (rec.kind === 'msg' || (rec.kind === 'control' && (rec.action === 'conv' || rec.action === 'app'))) pushConvs() })
    room.on('changed', pushConvs)
    // records that came in a catch-up batch: the page reloads the threads it holds for this room
    room.on('caught-up', ({ added }) => push('resync', { topic: t, added }))
    room.on('agent-state', (e) => { push('agent-state', { topic: t, ...e }); pushConvs() })
    room.on('chain', () => { pushRoom(); pushRooms() })
    room.on('presence', () => { pushSoon(`participants:${t}`, 'participants', () => ({ topic: t, participants: room.participantsList() })); pushRooms() })
    room.on('agent-error', (e) => push('agent-error', { topic: t, ...e }))
    room.on('activity', (rec) => push('activity', { topic: t, rec }))
    room.on('fork', (f) => push('fork', { topic: t, seq: f.seq }))
    room.on('file-progress', (p) => push('file-progress', { topic: t, ...p }))
    room.on('file', (f) => push('file-progress', { topic: t, hash: f.hash, percent: 100, done: true }))
    room.on('file-removed', (f) => push('file-removed', { topic: t, hash: f.hash }))
    // the list of files changed with no message to say so (a file of the sources folder)
    room.on('files', () => pushSoon(`files:${t}`, 'files', () => ({ topic: t })))
  }
  // pearcore-level counters for the debug route (what arrives, what gets rejected)
  const pcEvents = { rejections: {} }
  {
    // count everything pearcore emits, and tally the reasons peers reject our messages with
    const em = app.core.emitter; const emit = em.emit.bind(em)
    em.emit = (ev, e, ...rest) => {
      pcEvents[ev] = (pcEvents[ev] ?? 0) + 1
      if (ev === 'Reject') { const k = `${e?.reason ?? "?"} (${e?.message?.payload?.linkedMessageType ?? e?.message?.payload?.type ?? "?"})`; pcEvents.rejections[k] = (pcEvents.rejections[k] ?? 0) + 1 }
      return emit(ev, e, ...rest)
    }
  }
  for (const r of app.rooms.values()) wire(r)
  app.on('room-added', (r) => { wire(r); pushRooms() })
  app.on('rooms-changed', pushRooms)
  app.on('proposals-changed', () => pushSoon('proposals', 'proposals', () => app.proposals()))
  app.on('room-renamed', ({ room }) => { push('room', () => snapshot(room)); pushRooms() })
  app.on('login-ask', (ask) => push('login-ask', ask))
  app.on('login-progress', (p) => push('login-progress', p))
  app.on('login', (p) => push('login', p))
  // this device's own sign-in code changed (shown, answered, signed in, refused, taken away)
  // (the code itself is not pushed: the page asks for it, and only the device's own page is given it)
  app.on('device-code', ({ code, ...v }) => push('device-code', v))
  async function withQr (v) {
    if (!v?.code) return v
    return { ...v, qr: await QRCode.toString(v.code, { type: 'svg', margin: 2, errorCorrectionLevel: 'L', color: { dark: '#000000', light: '#ffffff' } }) }
  }
  app.on('knocks', () => push('knocks', { knocks: app.login?.knocks() ?? [], asking: app.login?.asking() ?? [] }))
  // where this device stands with an account, and the devices that left it (names and dates, nothing else)
  const accountOf = () => accountView()
  const accountView = () => { const a = app.account(); return { ...a, out: a.out ? { at: a.out.at, why: a.out.why, account: a.out.account } : null, left: a.holdsKey ? app.devicesOut() : [] } }
  app.on('account-changed', () => push('account', accountView()))

  const need = (cond, msg, status = 400) => { if (!cond) { const e = new Error(msg); e.status = status; throw e } }
  // ?conv= on a route: a conversation id, else the room's main conversation
  const convArg = (url) => { const c = url.searchParams.get('conv'); if (c && !isConvId(c)) need(false, 'not a conversation id'); return c || MAIN }
  const pick = (key) => { const r = app.find(key); need(r, key ? `no room "${key}"` : 'no rooms yet. Create one first', 404); return r }
  // the default `as`: the local human; on a device with none, the only local participant; else say what's available
  const localHuman = () => {
    const names = Object.keys(cfg.participants)
    return Object.entries(cfg.participants).find(([, p]) => p.role === 'human')?.[0] ?? (names.length === 1 ? names[0] : undefined)
  }
  const nameOrDie = (as) => { need(as, `say who's posting: --as NAME (on this device: ${Object.keys(cfg.participants).join(', ') || 'nobody yet'})`); return as }
  // an agent replying without naming a room answers wherever it was given a turn
  // (never "the first room on the device": on 2026-12-23 that put one project's picture in another)
  const roomForAgent = (as, key) => {
    if (key) return pick(key)
    const all = [...app.rooms.values()]
    const busy = all.find((r) => r.runners.get(as)?.busy)
    if (busy) return busy
    const sits = all.filter((r) => r.room.participantsList().some((p) => p.name === as && p.status === 'active'))
    need(sits.length === 1, sits.length ? `@${as} is in ${sits.length} rooms: say which, --room "NAME"` : `@${as} is in no room on this device`)
    return sits[0]
  }
  const notes = new DebugNotes(app)
  // the other devices' notes this one follows: joined again, and what arrived while we were off is fetched
  notes.followAll().catch((err) => console.error('[debug] follow:', err.message))
  // the Claude subscription login, driven from the app (src/claude-login.js); a phone runs no agent, so none there
  const onPhone = typeof Bare !== 'undefined'
  const claude = new ClaudeLogin({ disabled: onPhone })
  claude.on('change', (s) => { claudeHeld = s; push('claude', s) })
  claude.status().then((s) => { claudeHeld = s }).catch(() => {}) // warm: the shell asks on its first page, and the CLI takes a moment to answer
  // in-app updates (src/updates.js, pearkit/updates): the channel Space is joined, records read, the desktop app swaps
  const updates = new Updates(app)
  app.updates = updates
  updates.on('change', (s) => push('updates', s))
  updates.start().catch((err) => console.error('[updates]', err.message))
  // First-run setup (docs/first-run.md): what this device has, so the shell knows which step is left. `agent` is
  // the device's choice for new seats: 'claude' (the login), a provider's name, or nothing chosen yet.
  const setupInfo = async () => {
    const s = loadSettings()
    const providers = app.providers()
    const held = await claude.status()
    const agent = s.agent ?? null
    const connected = agent && agent !== 'claude' ? providers.some((p) => p.name === agent && p.ready) : held.loggedIn
    let name = null; try { name = localHuman() } catch {}
    // a device that already has rooms was set up before this flow existed: it is not asked again
    const done = s.setupDone !== undefined ? !!s.setupDone : (cfg.rooms?.length ?? 0) > 0
    return { name, device: cfg.deviceName, canHost: !onPhone, claude: held, providers, presets: PROVIDER_PRESETS, agent, connected: !!connected, workspace: app.workspace(), workspaceSet: !!s.workspace, done }
  }

  const routes = {
    // no-store: the page is read from disk every request, so a reload should always be the UI that is on disk now.
    // Without it a phone can sit on a cached copy and "the fix isn't there" is really "the browser kept yesterday's".
    'GET /': (req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(readFileSync(UI)) },
    'GET /jsQR.js': (req, res) => { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'max-age=86400' }); res.end(readFileSync(join(dirname(UI), 'jsQR.js'))) },

    'GET /api/state': (req, res, url) => {
      const r = app.find(url.searchParams.get('room'))
      const conv = convArg(url)
      return {
        device: { name: cfg.deviceName, ref: device.ref, root: cfg.root ? app.root().ref : null, participants: Object.entries(cfg.participants).map(([name, p]) => ({ name, role: p.role, ref: p.ref, bridge: p.bridge?.kind })), desktop: !!process.versions?.electron, canHost: typeof Bare === 'undefined', version: runningInfo() },
        rooms: app.list(),
        canTranscribe: canTranscribe(cfg),
        current: r ? snapshot(r.room, conv) : null
      }
    },

    // ---- conversations (docs/projects-api.md) ----
    'GET /api/convs': (req, res, url) => pick(url.searchParams.get('room')).room.conversations(),
    'POST /api/convs': async (req) => {
      const { room: key, title, runtime, text } = await body(req)
      const { room } = pick(key)
      const c = await room.setConversation(localHuman(), { title: String(title ?? 'New conversation').trim().slice(0, 120) || 'New conversation', runtime: runtime === undefined ? undefined : runtime })
      if (String(text ?? '').trim()) await room.post(localHuman(), text, { conv: c.conv })
      return room.conversation(c.conv) ?? c
    },
    'POST /api/convs/rename': async (req) => {
      const { room: key, conv, title } = await body(req)
      const { room } = pick(key)
      need(isConvId(conv), 'which conversation?'); need(String(title ?? '').trim(), 'a conversation needs a title')
      return room.setConversation(localHuman(), { conv, title: String(title).trim().slice(0, 120) })
    },
    'POST /api/convs/archive': async (req) => {
      const { room: key, conv, archived = true } = await body(req)
      const { room } = pick(key)
      need(isConvId(conv) && conv !== MAIN, 'the main conversation stays')
      return room.setConversation(localHuman(), { conv, archived: !!archived })
    },
    // delete a conversation: it leaves every list, here and on the other devices (deleted: false brings it back).
    // It is archived in the same note, so a device on an older version hides it too.
    'POST /api/convs/delete': async (req) => {
      const { room: key, conv, deleted = true } = await body(req)
      const { room } = pick(key)
      need(isConvId(conv) && conv !== MAIN, 'the main conversation stays')
      return room.setConversation(localHuman(), { conv, deleted: !!deleted, archived: !!deleted })
    },
    'POST /api/convs/runtime': async (req) => {
      const { room: key, conv, runtime = null } = await body(req)
      const { room, runners } = pick(key)
      need(isConvId(conv), 'which conversation?')
      const c = await room.setConversation(localHuman(), { conv, runtime })
      for (const r of runners.values()) r.retire?.(conv) // that conversation's processes start over with the new runtime
      return c
    },

    // ---- projects: a room bound to a folder, with its own seat ----
    'POST /api/projects': async (req) => {
      const { folder, name, agent, via, engine, profile, home, prompt, org, place, inside = false } = await body(req)
      // its agent on another of the owner's devices, or made on a device that holds no folder (the phone): the
      // project is made here now, and that device starts its agent when it is online (2026-12-13; nobody waits)
      const elsewhere = home && home !== device.ref && home !== cfg.deviceName
      if (elsewhere || typeof Bare !== 'undefined') return app.newProject({ name, org, prompt, starts: elsewhere ? home : null, engine })
      const sub = (base) => join(base, String(name).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'project')
      if (!String(folder ?? '').trim()) {
        need(String(name ?? '').trim(), 'a project needs a folder or a name')
        const dir = sub(app.placeFor({ org, place }))
        mkdirSync(dir, { recursive: true })
        return app.createProject({ folder: dir, name, agent, via, engine, profile, org })
      }
      // `inside`: the folder chosen is where the project's own folder goes, not the project's folder. So is a folder
      // that already belongs to a project: a second project there would only be refused
      if (inside || app.isProjectFolder(folder)) {
        need(String(name ?? '').trim(), 'a project needs a name')
        need(existsSync(resolvePath(String(folder).trim())), `no such folder: ${folder}`)
        const dir = sub(resolvePath(String(folder).trim()))
        need(!app.isProjectFolder(dir), `${dir} is already a project: choose another name`)
        mkdirSync(dir, { recursive: true })
        return app.createProject({ folder: dir, name, agent, via, engine, profile, org })
      }
      return app.createProject({ folder, name, agent, via, engine, profile, org })
    },
    // the owner's devices, for "where should this project live?": [{ ref, name, online, here }]
    'GET /api/devices': () => app.devices(),
    // leaving an account (docs/how-a-device-signs-in.md, "Leaving an account"): where this device stands, the
    // devices that left, this device signing out, the account's device taking another one out. The two acts are
    // done at the device itself, never through a page opened from somewhere else.
    'GET /api/account': () => accountView(),
    'GET /api/devices/out': () => ({ devices: app.devicesOut() }),
    // moving the account to a new key (docs/moving-the-account-key.md). On this device only: never over the network.
    'GET /api/account/move/plan': (req) => { need(!isRemote(req), 'a move of the account is made on the device itself', 403); return app.movePlan() },
    'POST /api/account/move': async (req) => {
      need(!isRemote(req), 'a move of the account is made on the device itself', 403)
      const { retire, to } = await body(req)
      await app.moveAccount({ retire, to })
      return accountView()
    },
    'POST /api/account/move/answer': async (req) => {
      need(!isRemote(req), 'a move is answered on the device itself', 403)
      const { follow } = await body(req)
      await app.moveAnswer({ follow: !!follow })
      return accountView()
    },
    'POST /api/account/key-change': async (req) => {
      need(!isRemote(req), 'a new key is let in on the device itself', 403)
      const { who, allow, refuse, undo, proofs } = await body(req)
      const PROOFS = ['code', 'call', 'person', 'channel']
      await app.keyChange({ who: String(who ?? ''), allow: !!allow, refuse: !!refuse, undo: !!undo, proofs: Array.isArray(proofs) ? proofs.filter((x) => PROOFS.includes(x)) : [] })
      return accountView()
    },
    //
    // Everything that runs on a device leaves with it (its agents are locked out at once). `keepAgents` is the
    // owner's own word that they stay; at a sign-out it is only asked, and answered on the account's device.
    'POST /api/account/signout': async (req) => { need(!isRemote(req), 'a device signs itself out', 403); const { keepAgents } = await body(req).catch(() => ({})); return app.signOut({ keepAgents: keepAgents === true }) },
    'POST /api/devices/remove': async (req) => {
      need(!isRemote(req), 'a device is removed from the device that holds the account key', 403)
      const { device, keepAgents } = await body(req)
      need(device, 'which device?')
      const { ref, ...r } = await app.removeDevice(String(device), { keepAgents: keepAgents === true })
      return r
    },
    // the agents of a device that left: { device, keep: true } lets them back in at once, keep: false locks them again
    'POST /api/devices/agents': async (req) => {
      need(!isRemote(req), 'done on the device that holds the account key', 403)
      const { device, keep } = await body(req)
      need(device, 'which device?')
      need(typeof keep === 'boolean', 'keep: true or false')
      return keep ? app.keepAgents(String(device)) : app.lockAgents(String(device))
    },
    // projects this device asked other devices for and has not seen arrive: [{ id, name, asked, home, via, ts, online }]
    'GET /api/projects/pending': () => app.pendingProjects(),
    'GET /api/workspace': () => ({ workspace: app.workspace() }),
    'POST /api/workspace': async (req) => { const { workspace } = await body(req); need(String(workspace ?? '').trim(), 'a folder'); return { workspace: saveSettings({ workspace: resolvePath(String(workspace).trim().replace(/^~(?=$|\/)/, homedir())), workspaceChosen: true }).workspace } },
    // Project folders (src/places.js): the default, whether a person chose it, and the folders that serve organizations
    'GET /api/places': (req, res, url) => ({ ...app.places(), options: url.searchParams.has('org') ? placeOptions(url.searchParams.get('org') || null, { places: loadSettings().places, workspace: app.workspace(), learned: app.learnedPlaces() }) : undefined }),
    // add a folder, or change which organizations it serves: { path, orgs: [...] }
    'POST /api/places': async (req) => {
      const { path, orgs = [] } = await body(req)
      const [p] = cleanPlaces([{ path, orgs }])
      need(p, 'an absolute folder path')
      need(existsSync(p.path), `no such folder: ${p.path}`)
      const rest = cleanPlaces(loadSettings().places).filter((x) => x.path !== p.path)
      saveSettings({ places: [...rest, p] })
      return app.places()
    },
    'POST /api/places/remove': async (req) => {
      const { path } = await body(req)
      const [p] = cleanPlaces([{ path }]); need(p, 'which folder?')
      saveSettings({ places: cleanPlaces(loadSettings().places).filter((x) => x.path !== p.path) })
      return app.places()
    },
    // take a room off this device (its seat and local records go; the folder on disk stays)
    'POST /api/rooms/org': async (req) => { const { room: key, org } = await body(req); need(key, 'which room?'); return app.setRoomOrg(key, org) },
    // (docs/removing-and-deleting.md) `everyone`: delete the space, from the device that holds it; `files`: also move
    // this device's project folder to the Trash
    'POST /api/rooms/remove': async (req) => { const { room: key, everyone = false, files = false } = await body(req); need(key, 'which room?'); return app.removeRoom(key, { everyone: !!everyone, files: !!files }) },
    // one of the owner's other devices proposes deleting the space; the device that holds it answers
    'GET /api/proposals': () => app.proposals(),
    'POST /api/rooms/propose': async (req) => { const { room: key, what = 'delete', files = false } = await body(req); need(key, 'which room?'); need(what === 'delete', 'only a deletion can be proposed'); return app.proposeDelete(key, { files: !!files }) },
    'POST /api/proposals/answer': async (req) => {
      const { room: key, id, choice = 'approve', files } = await body(req)
      need(key, 'which room?'); need(id, 'which proposal?'); need(['approve', 'decline', 'withdraw'].includes(choice), 'approve, decline or withdraw')
      return app.answerProposal(key, id, { choice, files: files === undefined ? undefined : !!files })
    },
    'POST /api/rooms/folder': async (req) => {
      const { room: key, folder } = await body(req)
      const { room } = pick(key)
      return app.setRoomFolder(room.topic, folder)
    },
    'GET /api/events': (req, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
      const w = streamer(res, () => { clearInterval(ka); sse.delete(w) })
      w(': hi\n\n')
      sse.add(w)
      const ka = setInterval(() => w(': ka\n\n'), 15000)
    },

    'GET /api/rooms': () => app.list(),
    'POST /api/rooms': async (req) => {
      const { name, members = [], model } = await body(req)
      const room = await app.createRoom(name, { members, model })
      return snapshot(room)
    },
    'GET /api/people': () => ({
      local: Object.entries(cfg.participants).filter(([, p]) => p.role === 'agent').map(([name]) => ({ name, role: 'agent', local: true })),
      known: app.knownPeople()
    }),
    // bring every device of yours (known from your other rooms) into this room
    'POST /api/rooms/devices': async (req) => {
      const { room: key } = await body(req)
      const { room } = pick(key)
      need(room.isOwner, 'only the room\'s owner can do that')
      return { added: await app.enrollOwnDevices(room) }
    },
    // Project agents (src/agents.js, claude bridge): a Claude Code conversation per room,
    // keyed from a project folder. Adding one is live; no restart.
    'GET /api/agents': async () => app.agents(),
    // one agent across every project: where it is now, and its home ({ home: topic | 'none' | null })
    'GET /api/agents/where': async (req, res, url) => {
      const name = url.searchParams.get('name')
      need(name, 'which agent?')
      return app.agentWhere(name)
    },
    'POST /api/agents': async (req) => {
      const { name, dir, permissionMode, tools, model, via, engine, profile } = await body(req)
      need(name, 'an agent needs a name'); need(dir, 'an agent needs a project folder (dir)')
      return app.addAgent({ name, dir, permissionMode, tools, model, via, engine, profile })
    },
    // how the daemon drives a project agent's Claude Code: cli (claude -p) or acp
    // how long an agent's ask waits for a person (minutes, 1–1440): one seat, or every seat on this device with name
    // omitted (the device default, in config.json askMinutes)
    'POST /api/agents/ask-minutes': async (req) => {
      const { name, minutes } = await body(req)
      return app.setAskMinutes(name, minutes)
    },
    // the seat's permission mode: default (ask), acceptEdits, plan, auto; bypass is refused
    'POST /api/agents/mode': async (req) => {
      const { name, mode, auto } = await body(req)
      need(name, 'which agent?')
      return app.setPermissionMode(name, mode, { auto })
    },
    // the seat's model (null or "default": the login's own) and provider (null or "claude": the login)
    'POST /api/agents/model': async (req) => {
      const { name, model, provider } = await body(req)
      need(name, 'which agent?')
      return app.setAgentModel(name, { model, provider })
    },
    // providers on this device: names, URLs and whether a token is held; the token itself is never answered
    'GET /api/providers': async () => ({ providers: app.providers(), presets: PROVIDER_PRESETS }),
    // the Claude login held by this computer, and a login in progress (the browser opens; a code can be pasted)
    'GET /api/claude': () => claude.info(),
    'POST /api/claude/login': () => claude.start(),
    'POST /api/claude/login/code': async (req) => claude.code((await body(req)).code),
    'POST /api/claude/login/cancel': () => claude.cancel(),
    'POST /api/claude/logout': () => claude.logout(),
    // first-run setup: what is done, and the device's choices (which agent new seats run on; the flow is finished)
    // in-app updates (docs/updates.md): the channel's state, the versions on it, one release in full; check, download,
    // install (the desktop app swaps itself), the channel's link/publisher/folder; a record signed with this device's
    // key (a channel of one's own), the folder registered in the Space (scripts/release.mjs), and the channel's Space
    // alone, made before the first ship under a new channel (scripts/release-key.mjs channel)
    'GET /api/updates': () => updates.state(),
    'GET /api/updates/release': (req, res, url) => { const r = updates.release(url.searchParams.get('id')); need(r, 'no such release', 404); return r },
    'POST /api/updates/check': () => updates.check(),
    'POST /api/updates/download': async (req) => { const { id } = await body(req); return updates.download(id) },
    'POST /api/updates/install': async (req) => { const { id } = await body(req); return updates.install(id) },
    'POST /api/updates/channel': async (req) => updates.setChannel(await body(req)),
    'POST /api/updates/record': async (req) => { const { record } = await body(req); need(record && typeof record === 'object', 'record required'); return updates.record(record) },
    'POST /api/updates/publish': async (req) => updates.publish(await body(req)),
    'POST /api/updates/space': () => updates.makeSpace(),
    'GET /api/setup': () => setupInfo(),
    'POST /api/setup': async (req) => {
      const { agent, done } = await body(req)
      const patch = {}
      if (agent !== undefined) {
        if (agent === null || agent === '' || agent === 'claude') patch.agent = agent ? 'claude' : null
        else { const n = checkProviderName(agent); need(app.providers().some((p) => p.name === n), `no provider "${n}" on this device`); patch.agent = n }
      }
      if (done !== undefined) patch.setupDone = !!done
      if (Object.keys(patch).length) saveSettings(patch)
      const info = await setupInfo()
      push('setup', info)
      return info
    },
    'POST /api/providers': async (req) => {
      const { name, baseUrl, token } = await body(req)
      need(name, 'a provider needs a name')
      return app.setProvider(name, { baseUrl, token })
    },
    'POST /api/providers/remove': async (req) => {
      const { name } = await body(req)
      need(name, 'which provider?')
      return app.removeProvider(name)
    },
    'POST /api/agents/via': async (req) => {
      const { name, via } = await body(req)
      need(name, 'which agent?')
      return app.setAgentVia(name, via)
    },
    // Peers' + for agents (2026-12-08): a new agent on this device, in its own folder under the workspace, joining
    // only the projects chosen. `agent`: 'claude' (this computer's login), 'hermes' (Hermes over ACP) or a provider's
    // name from setup. Another device's agent is added on that device for now.
    // the agents this computer brought back (piece 1): its own Undo, and Bring it back
    'POST /api/agents/back': async (req) => {
      need(!isRemote(req), 'from this computer only', 403)
      const { agent, undo = false } = await body(req)
      need(typeof agent === 'string' && agent, 'which agent?')
      return accountOf(await app.agentBack(agent, { undo: !!undo }))
    },
    // the account's answer to an agent a computer signed in (piece 2): undo (ban), allow (again), seen
    'POST /api/agents/notice': async (req) => {
      need(!isRemote(req), 'from this computer only', 403)
      const { id = null, act } = await body(req)
      need(['undo', 'allow', 'seen'].includes(act), 'act is undo, allow or seen')
      return accountOf(await app.agentNotice(id, act))
    },
    // the switch per computer: may it sign its agents in
    'POST /api/agents/signer': async (req) => {
      need(!isRemote(req), 'from this computer only', 403)
      const { device: name, may } = await body(req)
      need(typeof name === 'string' && name && typeof may === 'boolean', 'say which computer, and may: true or false')
      return accountOf(await app.agentSigner(name, may))
    },
    // start an agent again in one project (piece 3: "Start again")
    'POST /api/agents/start': async (req) => {
      const { room: key, agent } = await body(req)
      const topic = app.find(key)?.room?.topic
      need(topic, 'no such project')
      return app.agentStart(topic, String(agent ?? ''))
    },
    'POST /api/agents/add': async (req) => {
      const { home, agent = 'claude', name, projects = [], bring = false } = await body(req)
      need(String(name ?? '').trim(), 'the agent needs a name')
      // an agent on another computer of the account: that computer is asked, in each project, and starts it when it
      // reads the request (now, or when it is next on)
      if (home && home !== device.ref && home !== cfg.deviceName) {
        const topics = (Array.isArray(projects) ? projects : []).map((k) => app.find(k)?.room?.topic).filter(Boolean)
        if (!topics.length) throw Object.assign(new Error('an agent on another device joins a project: choose one'), { status: 400 })
        const engine = agent === 'hermes' ? 'hermes' : 'claude'
        let out = null
        for (const topic of topics) out = await app.askAgent({ topic, device: home, name, engine, bring: !!bring })
        return { name: out.name, asked: out.device, online: out.online }
      }
      const clean = seatName(name) || 'agent' // a name that can be a name (32 at most)
      const dir = join(app.placeFor({}), 'agents', clean) // the workspace rules (src/places.js), as projects
      mkdirSync(dir, { recursive: true })
      const rooms = (Array.isArray(projects) ? projects : []).map((k) => app.find(k)?.room?.topic).filter(Boolean)
      const r = await app.addAgent({ name: clean, dir, via: 'acp', engine: agent === 'hermes' ? 'hermes' : 'claude', rooms })
      if (agent !== 'claude' && agent !== 'hermes' && agent !== 'home' && cfg.providers?.[agent]) {
        cfg.participants[clean].bridge.provider = agent
        saveConfig(cfg)
      }
      return { name: r.name, enrolled: r.enrolled, dir: r.dir }
    },
    'POST /api/agents/engine': async (req) => {
      const { name, engine, profile } = await body(req)
      need(name, 'which agent?')
      return app.setAgentEngine(name, engine, { profile })
    },
    // what a project agent may do without asking: a preset (lab, none) or a list of rules
    'POST /api/agents/tools': async (req) => {
      const { name, tools } = await body(req)
      need(name, 'which agent?')
      return app.setAgentTools(name, tools)
    },
    'POST /api/rooms/add': async (req) => {
      const { room: key, name } = await body(req)
      const { room } = pick(key)
      if (cfg.participants[name]) {
        // a local agent: sign it in directly with its own consent
        const p = app.participants[name]
        const { consent } = await import('rkey')
        return { enrolled: await room.approve({ participants: [{ ref: p.signer.ref, name, role: p.role, consent: await consent(p.signer, room.cfg.root) }] }, { addBack: true }) }
      }
      return app.addMember(room.topic, name)
    },

    'POST /api/send': async (req) => {
      const { room: key, as = localHuman(), text, re = [], pass = false, via, att, conv } = await body(req)
      nameOrDie(as)
      if (conv) need(isConvId(conv), 'not a conversation id')
      const { room, runners } = runners0(as, key)
      // a mirrored terminal exchange is just recorded: no turns, no rounds, no glossary
      if (via === 'mirror') return { ...(await room.post(as, text, { via, conv })), roomName: room.cfg.name }
      const runner = runners.get(as)
      if (pass) { runner?.answered({ passed: true, conv }); return { ok: true, passed: true, room: room.cfg.name } }
      const reIds = re.length ? re : (runner?.offered ?? [])
      // dictated messages get the transcription fixes before they're signed
      const fixed = via === 'voice' ? applyFor(text, room.cfg.name) : { text, fixes: [] }
      // a file belongs with its message: one this device shared into another of its rooms is moved here first
      for (const a of Array.isArray(att) ? att : []) {
        if (a?.kind !== 'file' || room.localFile(String(a.hash))) continue
        const other = [...app.rooms.values()].find((o) => o.room !== room && o.room.localFile(String(a.hash)))
        if (other) await room.takeFileFrom(other.room, a)
      }
      const rec = await room.post(as, fixed.text, { re: reIds, via, att, conv })
      runner?.answered({ conv: rec.conv })
      return { ...rec, roomName: room.cfg.name, fixes: fixed.fixes }
    },
    'POST /api/control': async (req) => {
      const { room: key, action, n, until, hours, agent, style, text, order, agents, name, conv, archived, runtime, seat, auto } = await body(req)
      const { room } = pick(key)
      // a seat's settings from the bot's profile: a signed, account-gated request the seat's host applies (and
      // writes back how the seat now runs); the same path on the host itself
      if (action === 'seat') {
        need(agent && room.participantsList().some((p) => p.name === agent && p.role === 'agent'), 'which seat?')
        need(seat && typeof seat === 'object' && Object.keys(seat).length, 'what should change?')
        if (seat.permissionMode !== undefined) checkPermissionMode(seat.permissionMode)
        if (seat.auto !== undefined && seat.auto !== null) checkAutoLimit(seat.auto)
        return room.control(localHuman(), 'seat', { agent, seat: { ...seat, applied: false } })
      }
      // the room's cap on Auto (account-gated): { minutes, turns }; both empty lifts it
      if (action === 'auto') return room.control(localHuman(), 'auto', { auto: checkAutoLimit(auto) })
      const ok = agent ? ['pause', 'resume', 'limit'] : ['extend', 'rounds', 'unlimited', 'until', 'pause', 'resume', 'reset', 'style', 'charter', 'rename', 'conv']
      if (action === 'rounds') need(Number.isInteger(Number(n)) && Number(n) >= 0 && Number(n) <= 1000, 'rounds: a whole number, 1 to 1000 (0 puts the default back)')
      if (action === 'rename') need(String(name ?? '').trim(), 'a room needs a name')
      if (action === 'conv') need(isConvId(conv), 'which conversation?')
      if (action === 'charter' && order !== undefined) need(Array.isArray(order) && order.every((o) => room.participantsList().some((p) => p.name === o && p.role === 'agent')), 'order must list agents in this room')
      if (action === 'charter' && agents !== undefined) {
        const isAgent = (x) => room.participantsList().some((p) => p.name === x && p.role === 'agent')
        need(agents && typeof agents === 'object' && Object.keys(agents).every(isAgent), 'agent rules must name agents in this room')
        for (const [x, r] of Object.entries(agents)) if (r?.wake === 'backup') need(r.backupFor && r.backupFor !== x && isAgent(r.backupFor), `${x}: backup for whom?`)
      }
      need(ok.includes(action), `unknown action "${action}"`)
      const u = until ?? (hours ? Date.now() + Number(hours) * 3600_000 : undefined)
      return room.control(localHuman(), action, { n: n === undefined || n === null ? undefined : Number(n), until: u, agent, style: style === 'verbose' ? 'verbose' : style ? 'concise' : undefined, text, order, agents, name, conv, archived, runtime })
    },

    // Permissions asked of a person (docs/project-agents.md "Asking a person"): the open asks, in one room or
    // every room; and the answer, a signed control only the owner's own devices may write.
    'GET /api/asks': (req, res, url) => {
      const key = url.searchParams.get('room')
      if (key) { const { room } = pick(key); return { asks: room.openAsks(url.searchParams.get('conv') || undefined).map((a) => ({ ...a, topic: room.topic, room: room.cfg.name })) } }
      const asks = []
      for (const { room } of app.rooms.values()) for (const a of room.openAsks()) asks.push({ ...a, topic: room.topic, room: room.cfg.name })
      return { asks: asks.sort((a, b) => a.ts - b.ts) }
    },
    'POST /api/asks/answer': async (req) => {
      const { room: key, ask, choice } = await body(req)
      const { room } = pick(key)
      need(ask, 'which ask?')
      const rec = await room.answer(localHuman(), ask, choice)
      return { ...room.view(rec), roomName: room.cfg.name }
    },

    // What this project's agents may read and run without asking (src/grants.js): the folder itself, the folders
    // beside it (the seat's lab preset), and what the owner granted, each a signed record. POST adds a folder (or a
    // rule) or withdraws one; only the owner's own devices may.
    'GET /api/grants': (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      const dir = room.cfg.folder ?? null
      return { folder: dir, beside: dir ? dirname(dir) : null, home: homedir(), grants: room.grants(dir), owner: room.isOwnerKey(room.local[localHuman()]?.signer?.ref) }
    },
    'POST /api/grants': async (req) => {
      const { room: key, folder, rule, revoke } = await body(req)
      const { room } = pick(key)
      const dir = room.cfg.folder ?? null
      let r = rule
      if (!r && folder) {
        const f = resolvePath(String(folder).replace(/^~(?=\/|$)/, homedir()))
        need(folderFor(f, dir) === f, `${folder}: not a folder a grant can open (home itself, a key or business folder, or the project or above it)`)
        r = `Read(/${f}/**)`
      }
      need(r, 'which folder?')
      const rec = await room.grant(localHuman(), r, { revoke: !!revoke, dir })
      return { ...room.view(rec), grants: room.grants(dir) }
    },

    // what each agent in this room has spent in the last day, measured
    'GET /api/spend': (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      const hours = Number(url.searchParams.get('hours')) || 24
      return { spend: room.spend(Date.now() - hours * 3600_000), caps: Object.fromEntries(room.participantsList().filter((p) => p.role === 'agent').map((p) => [p.name, room.ruleFor(p.name).tokensPerDay])) }
    },
    // a CLI agent's runtime reports what a wake cost (Claude Code does this from its
    // own transcript, where the tokens are recorded per turn)
    'POST /api/usage': async (req) => {
      const { room: key, as, usage, text } = await body(req)
      const { room } = pick(key)
      need(as, 'say which agent spent it: as')
      need(usage && typeof usage === 'object', 'usage required')
      const rec = await room.activity(as, String(text || 'answered').slice(0, 200), { usage })
      need(rec, `${as} isn't an active agent on this device`)
      return { ok: true, spend: room.spend()[as] ?? null, overBudget: room.overBudget(as) }
    },

    // Debug notes (src/debug-notes.js): the mic button in the UI saves one here.
    'GET /api/debug/space': async () => notes.info(),
    // what this device sees of any space it has joined (debugging a pull): its files, peers; ?name= or ?topic=
    'GET /api/debug/space/files': async (req, res, url) => {
      const q = url.searchParams.get('name') ?? ''; const t = url.searchParams.get('topic') ?? ''
      const sp = (await app.core.space.list()).find((s) => s.spaceName === q || (t && s.topicHash.startsWith(t)))
      need(sp, 'no such space here', 404)
      const list = app.core.managers.spaceFileList.get(sp.topicHash) ?? {}
      let peers = 0; try { peers = app.core.managers.sockets.getConnectedSockets({ topics: [sp.topicHash] }).length } catch {}
      return { name: sp.spaceName, topic: sp.topicHash, isSync: sp.isSync, peers, files: Object.entries(list).map(([p, v]) => ({ path: p, versions: Object.keys(v).length, providers: Object.values(v).map((x) => Object.keys(x.peers ?? {}).length) })) }
    },
    'GET /api/debug/notes': async () => ({ ...(await notes.info()), notes: notes.list() }),
    // where this device's notes stand with their readers (the phone's bubble and its dot): see DebugNotes.status
    'GET /api/debug/sync': async () => { await notes.open().catch(() => {}); return notes.status() },
    // this device's own downloads in flight (a pull that takes long): what each one waits for
    'GET /api/debug/downloads': () => notes.downloads(),
    // The recording first, as it is, streamed to the note's folder: any length (a file, not a message).
    'POST /api/debug/note-audio': async (req, res, url) => {
      const { id, file, name } = notes.audioPath(url.searchParams.get('id'), url.searchParams.get('type') ?? '')
      const { createWriteStream } = await import('node:fs')
      await new Promise((resolve, reject) => { const w = createWriteStream(file); req.pipe(w); w.on('finish', resolve); w.on('error', reject); req.on('error', reject) })
      return { id, file: name, bytes: statSync(file).size }
    },
    // Then the steps and the details (the audio inside, base64, from a page older than note-audio).
    'POST /api/debug/note': async (req) => {
      const n = JSON.parse(await rawBody(req, MAX_NOTE_BODY) || '{}')
      const audio = n.audio ? Buffer.from(String(n.audio), 'base64') : null
      need(Array.isArray(n.trace), 'a note needs its trace')
      const saved = await notes.save({ id: n.id, audio, audioType: n.audioType, audioFile: !!n.audioFile, trace: n.trace, meta: n.meta })
      return { ...saved, sharelink: (await notes.info()).sharelink }
    },
    // Share a saved note into a room: its files by hash (like any shared file) and one message that opens no
    // turn (via 'note'). This is how a note taken on the phone reaches the machine where someone can read it;
    // desktops fetch the files as soon as the message lands, so the phone need not stay awake.
    'POST /api/debug/share': async (req) => {
      const { id, room: key } = await body(req)
      const { room } = pick(key)
      const n = notes.list().find((x) => x.id === id || (id && x.id.startsWith(id)))
      need(n, 'no such note', 404)
      const dir = join(notes.dir, 'notes', n.id)
      const att = []
      for (const f of [n.audio, n.trace ?? 'trace.jsonl', 'note.json'].filter(Boolean)) att.push(await room.shareFile(join(dir, f), { name: `${n.id}-${f}` }))
      const secs = Math.round(Number(n.seconds) || 0)
      const text = `Debug note ${n.id} · ${Math.floor(secs / 60)}m${String(secs % 60).padStart(2, '0')}s · ${n.steps ?? '?'} steps${n.room ? ` · in ${n.room}` : ''}${n.audio ? '' : ' · no audio'}${n.window ? ` · ${n.window}` : ''}`
      const rec = await room.post(localHuman(), text, { via: 'note', att })
      return { ...rec, roomName: room.cfg.name, files: att.length }
    },
    // Read another device's notes by its link (Settings → Debug → the notes link). Waits for that device.
    'POST /api/debug/pull': async (req) => {
      const { link, wait } = await body(req)
      need(link, 'paste the notes link')
      return notes.pull(link, { waitMs: Math.min(Number(wait) || 45_000, 180_000) })
    },
    // follow another device's notes: fetched whenever that device is heard from, from now on (see DebugNotes.follow)
    'POST /api/debug/follow': async (req) => {
      const { link } = await body(req)
      need(link, 'paste the notes link')
      return notes.follow(link)
    },
    'POST /api/debug/unfollow': async (req) => {
      const { host } = await body(req)
      need(host, 'which device? (rkeychat notes: "following …")')
      return notes.unfollow(host)
    },

    // One key the owner removed or banned, put back as it was (this was "unban": it used to leave the key waiting
    // for a new invitation; since 2026-12-02 the owner's undo is the whole of it).
    'POST /api/unban': async (req) => {
      const { room: key, ref } = await body(req)
      const { room } = pick(key)
      need(room.isOwner, 'only the room owner can add a key back')
      const m = room.members().find((x) => room.putOut(x.ref) && (x.ref === ref || x.ref.slice(8).startsWith(ref) || x.ref.includes(ref)))
      need(m, `no removed key matching ${ref}`)
      await room.addBackKey(m.ref)
      return { ok: true, unbanned: m.ref, back: m.ref }
    },
    // Removing a person and adding them back (docs/removing-and-deleting.md, "People").
    //   remove:   { room, name, everywhere? }  the owner puts them out of this room, or of every room of theirs
    //   add-back: { room, name, everywhere? }  the undo, at once; nothing is asked of the person
    //             { name, everywhere: true, at? } with no room: the undo of "everywhere", from the list in Settings
    //   hide:     { room, name, hidden? }      this device stops listing a gone person (they stay removed)
    'POST /api/members/remove': async (req) => {
      const { room: key, name, everywhere = false } = await body(req)
      need(name, 'who?')
      const { room } = pick(key)
      need(room.isOwner, 'only the room owner can remove someone')
      need(!cfg.participants[name] || cfg.participants[name].role !== 'human', 'that is you: a device of yours is removed under Settings, Devices')
      return app.removePerson(room.topic, name, { everywhere: !!everywhere })
    },
    'POST /api/members/add-back': async (req) => {
      const { room: key, name, everywhere = false, at } = await body(req)
      need(name, 'who?')
      if (!key && everywhere) return app.addBackEverywhere(name, at) // from the list in Settings: no room is open
      const { room } = pick(key)
      return app.addBack(room.topic, name, { everywhere: !!everywhere })
    },
    'POST /api/members/hide': async (req) => {
      const { room: key, name, hidden = true } = await body(req)
      need(name, 'who?')
      return pick(key).room.hideGone(name, hidden !== false)
    },
    'GET /api/members/removed-everywhere': () => app.removedEverywhere(),
    'POST /api/readopt': async (req) => {
      const { room: key, ref } = await body(req)
      const { room } = pick(key)
      need(room.isOwner, 'only the room owner can re-adopt')
      const m = room.members().find((x) => x.status === 'revoked' && (x.ref === ref || x.ref.slice(8).startsWith(ref) || x.ref.includes(ref)))
      need(m, `no revoked key matching ${ref}`)
      return { ok: true, appended: await room.readopt(m.ref) }
    },
    'POST /api/revoke': async (req) => {
      // by name: the whole account (every top-level key with that name, children cascade);
      // with `key` (a ref or prefix): just that key, e.g. the old one after a key roll
      const { room: key, name, ref, reason = 'removed' } = await body(req)
      need(['removed', 'banned', 'compromised'].includes(reason), 'reason is removed, banned or compromised')
      const { room } = pick(key)
      const active = room.members().filter((x) => x.status === 'active')
      if (ref) {
        const m = active.find((x) => x.ref === ref || x.ref.includes(ref) || x.ref.slice(8).startsWith(ref))
        need(m, `no active key matching ${ref}`)
        await room.revoke(m.ref, reason)
        const devices = await room.pruneDevices(reason)
        return { ok: true, revoked: [m.ref], devices }
      }
      const byRef = (ref) => active.find((x) => x.ref === ref) ?? room.state?.get(ref)
      need(active.some((x) => x.name === name && isTopKey(x, byRef) && !x.label?.startsWith('device:')), `nobody called ${name} in this room`)
      if (cfg.participants[name] && !room.isOwner) { await room.leave(name); return { ok: true } }
      const r = await room.removePerson(name, reason)
      return { ok: true, revoked: r.revoked, devices: r.devices.length }
    },

    // NDJSON stream of turns for a stream-bridged agent, across all rooms
    // (or one, with ?room=). This is what `rkeychat wait` reads.
    'GET /api/wait': (req, res, url) => {
      const as = url.searchParams.get('as')
      const only = url.searchParams.get('room')
      need(cfg.participants[as]?.role === 'agent' && (cfg.participants[as].bridge?.kind ?? 'stream') === 'stream', `${as} is not a stream agent on this device`)
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' })
      const offs = []
      let ka = null
      const w = streamer(res, () => { clearInterval(ka); app.off('room-added', attach); offs.forEach((off) => off()) })
      w(JSON.stringify({ type: 'ready', name: as }) + '\n')
      const attach = ({ room, runners }) => {
        if (only && room.topic !== only && room.cfg.name !== only) return
        const runner = runners.get(as)
        if (runner) offs.push(runner.listen((turn) => w(JSON.stringify({ type: 'turn', room: room.cfg.name, topic: room.topic, ...turn }) + '\n')))
      }
      for (const r of app.rooms.values()) attach(r)
      app.on('room-added', attach)
      ka = setInterval(() => w(JSON.stringify({ type: 'ka' }) + '\n'), 30000)
    },

    // Live dictation is a WebSocket on this path (src/live.js, attachLive, which takes the upgrade); a plain request
    // gets told so
    'GET /api/live': () => { throw Object.assign(new Error('live dictation is a WebSocket: open /api/live with an upgrade'), { status: 426 }) },
    // Dictation: audio in, text out. Transcribed on this machine; fixes applied.
    'POST /api/dictate': async (req) => {
      need(canTranscribe(cfg), 'no local transcriber on this device')
      const bytes = await rawBody(req)
      const dir = join(dataDir(), 'tmp'); mkdirSync(dir, { recursive: true })
      const file = join(dir, `${randomBytes(6).toString('hex')}.${extFor(req.headers['content-type'])}`)
      writeFileSync(file, bytes)
      try {
        const raw = await transcribe(cfg, file)
        const { text, fixes } = applyGlossary(raw)
        return { text, raw, fixes }
      } finally { rmSync(file, { force: true }) }
    },
    // Attachments: store by content hash in the room; voice gets a local transcript.
    // ---- files by hash (pearcore drive) ----
    // Upload from the GUI: streamed to disk (any size), then shared into the space.
    'POST /api/upload': async (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      const name = String(url.searchParams.get('name') ?? 'file').replace(/[\/\\]/g, '_').trim() || 'file'
      const dir = join(room.store.dir, 'files', 'incoming', randomBytes(6).toString('hex')); mkdirSync(dir, { recursive: true })
      const file = join(dir, name)
      const { createWriteStream } = await import('node:fs')
      await new Promise((resolve, reject) => { const w = createWriteStream(file); req.pipe(w); w.on('finish', resolve); w.on('error', reject); req.on('error', reject) })
      const att = await room.shareFile(file)
      room.placeInFolder(att) // a project: it is in the project's folder too, where its seat can read it
      return att
    },
    // A file from an address (the add-files window's "Download from link", as PearDrive's): fetched to disk here, then
    // shared into the space like an upload. A plain file address; a page (a post, a video page) comes back as that page.
    'POST /api/upload-link': async (req) => {
      const { room: key, url } = await body(req)
      const { room } = pick(key)
      let u
      try { u = new URL(String(url ?? '').trim()) } catch { throw Object.assign(new Error('that is not an address'), { status: 400 }) }
      need(u.protocol === 'https:' || u.protocol === 'http:', 'only http and https addresses')
      const res = await fetch(u, { redirect: 'follow' })
      need(res.ok && res.body, `the address answered ${res.status}`)
      const cd = res.headers.get('content-disposition') ?? ''
      const fromHeader = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)?.[1]
      const fromPath = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '')
      const name = (fromHeader || fromPath || u.hostname).replace(/[\/\\]/g, '_').trim().slice(0, 200) || 'download'
      const dir = join(room.store.dir, 'files', 'incoming', randomBytes(6).toString('hex')); mkdirSync(dir, { recursive: true })
      const file = join(dir, name)
      // read whole (no node:stream: the phone's daemon runs on Bare, which has none, and bare-pack follows every
      // import, a dynamic one too); a link is a file to share, not a stream to hold
      writeFileSync(file, Buffer.from(await res.arrayBuffer()))
      const att = await room.shareFile(file)
      room.placeInFolder(att) // a project: it is in the project's folder too, where its seat can read it
      return att
    },
    // Share a file already on this device (CLI, agents): no copy, the original is the source.
    // `as`: a seat that names no room shares where it is working, the room its message will land in (until
    // 2026-12-09 this took the device's first room, and the message went to the seat's: a file nobody could get).
    'POST /api/share': async (req) => {
      const { room: key, path, name, as } = await body(req)
      const { room } = as ? runners0(as, key) : pick(key)
      need(path, 'path is required')
      const att = await room.shareFile(path, { name })
      room.placeInFolder(att)
      return att
    },
    // Fetch a shared file from the room; answers when it's on this device.
    'POST /api/fetch': async (req) => {
      const { room: key, hash, root, as } = await body(req)
      const { room } = as ? runners0(as, key) : pick(key)
      const att = fileAtt(room, String(root ?? hash ?? ''))
      need(att, 'no such file in this room', 404)
      const path = await room.fetchFile(att)
      // a seat asking: the copy in its project's folder, which it may read (the room's own is in the data folder);
      // in a room with no folder, a copy of its own outside every forbidden place (file-handover.js)
      if (!as) return { ...att, path }
      return { ...att, path: room.placeInFolder(att) || handOver({ from: path, att, seat: as, topic: room.topic ?? room.cfg?.topic }) || path }
    },
    // A file of one room shared into another of this device's rooms (Guy, 2026-12-25: "I should be able to take the
    // registration of the file and just post it directly into any other chat or group or space"). The other room
    // gets its own copy and offers it to its own members; what comes back is the file as that room knows it, for
    // the message that carries it there (POST /api/send). A file that is not on this device yet is brought down
    // first. The same room (another conversation of it): the file is already its own.
    'POST /api/files/share-to': async (req) => {
      const { from, to, hash, root } = await body(req)
      const src = pick(from).room; const dst = pick(to).room
      const att = fileAtt(src, String(root ?? hash ?? ''))
      need(att, 'no such file in that room', 404)
      if (src === dst) return att
      need(!dst.closed?.(), 'that space was deleted by its owner: nothing can be shared into it', 403)
      let local = src.localFile(att.hash)
      if (!local) {
        try { local = await src.fetchFile(att) } catch (err) { need(false, `it is not on this device, and it could not be brought down (${err.message})`, 409) }
      }
      const got = await dst.shareFile(local, { name: att.name })
      dst.placeInFolder(got) // a project: it is in the project's folder too, where its seat can read it
      return got
    },
    // Take a file off this device (its bytes stay with whoever else has them); the room does not bring it back.
    'POST /api/files/remove': async (req) => {
      const { room: key, hash, root } = await body(req)
      const { room } = pick(key)
      const att = fileAtt(room, String(root ?? hash ?? ''))
      need(att, 'no such file in this room', 404)
      return room.removeLocalFile(att)
    },
    // Delete files for everyone (an admin: the owner's devices): { room, hashes: [...] }
    'POST /api/files/delete': async (req) => {
      const { room: key, hashes, hash } = await body(req)
      const { room } = pick(key)
      return room.deleteFiles(localHuman(), hashes ?? [hash])
    },
    'GET /api/files': (req, res, url) => {
      const as = url.searchParams.get('as')
      const { room } = as ? runners0(as, url.searchParams.get('room')) : pick(url.searchParams.get('room'))
      // what came with a message, and what is in the sources folder: of those the newest for each path, with
      // `source`, its path inside that folder
      const log = room.log(); const latest = latestSources(log)
      const seen = new Map()
      const deleted = room.blocked().hashes // deleted for everyone by an admin: not listed
      const last = new Map() // hash -> when it was last shared
      for (const r of log) {
        const source = isSource(r)
        for (const a of r.att ?? []) {
          if (a.kind !== 'file' || deleted.has(a.hash) || (source && latest.get(a.path) !== r.id)) continue
          if (r.ts > (last.get(a.hash) ?? 0)) last.set(a.hash, r.ts)
          if (seen.has(a.hash)) continue
          seen.set(a.hash, { ...a, by: r.name, ts: r.ts, local: !!room.localFile(a.hash), providers: room.providersOf(a).length, fetching: room.fetching.has(a.hash), ...(room.waits(a) ? { waits: true } : {}), ...(source ? { source: sourceRel(a.path) } : {}) })
        }
      }
      // a file that is not here and that no device that is on holds says where it stands: its devices are off,
      // some device was not heard from, or no device holds it any more (file-holders.js, 2026-12-30)
      room.noteHolders()
      const look = room.heldLook()
      for (const f of seen.values()) {
        if (f.local || f.fetching) continue
        const held = room.heldOf(f, last.get(f.hash) ?? f.ts, look)
        if (held) f.held = held
      }
      return [...seen.values()]
    },

    'POST /api/blob': async (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      const mime = String(req.headers['content-type'] ?? 'application/octet-stream').split(';')[0].trim()
      const bytes = await rawBody(req)
      const hash = room.store.putBlob(bytes)
      let transcript
      if (mime.startsWith('audio/') && canTranscribe(cfg)) {
        const dir = join(dataDir(), 'tmp'); mkdirSync(dir, { recursive: true })
        const file = join(dir, `${hash.slice(0, 12)}.${extFor(mime)}`)
        writeFileSync(file, bytes)
        try { transcript = applyGlossary(await transcribe(cfg, file)).text } catch {} finally { rmSync(file, { force: true }) }
      }
      return { hash, mime, size: bytes.length, transcript }
    },
    // Agent activity: a hook or bridge reports what an agent is doing.
    'POST /api/activity': async (req) => {
      const { room: key, as, text } = await body(req)
      need(cfg.participants[as]?.role === 'agent', `${as} is not an agent on this device`)
      need(String(text ?? '').trim(), 'nothing to report')
      const { room } = roomForAgent(as, key)
      const rec = await room.activity(as, String(text).trim())
      return { ok: !!rec }
    },
    // A window of the feed: ?room=&limit= plus one of before=<id> (older), after=<id> (newer) or around=<id>
    // (that message in the middle, for jumping to it); none gives the newest. -> { log, hasOlder, hasNewer }
    'GET /api/log': (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      const q = (k) => url.searchParams.get(k) || undefined
      const out = room.page({ before: q('before'), after: q('after'), around: q('around'), limit: q('limit'), conv: convArg(url) })
      need(out, 'that message is not in this room', 404)
      return out
    },
    // Search. ?q= words; a message matches when it has every one of them, anywhere and in any order (each as a
    // word or its start). Newest first.
    //   with &room=: that room only -> { engine, results: [{ id, ts, name, snippet }] }
    //   without:     every room you're in, merged -> results also carry { topic, room } (the room's name)
    // Snippets mark each match with \u0002 ... \u0003 for the page to highlight.
    'GET /api/search': (req, res, url) => {
      const q = url.searchParams.get('q') ?? ''
      const limit = Number(url.searchParams.get('limit')) || 50
      const key = url.searchParams.get('room')
      if (key) { const { room } = pick(key); return { engine: room.search.engine, results: room.find(q, { limit, conv: url.searchParams.get('conv') || undefined }) } }
      const results = []
      for (const { room } of app.rooms.values()) {
        if (!room.chain) continue // not admitted yet: nothing of it is ours to read
        for (const r of room.find(q, { limit })) results.push({ ...r, topic: room.topic, room: room.cfg.name })
      }
      return { results: results.sort((a, b) => b.ts - a.ts).slice(0, limit) }
    },
    // when an agent last posted before a message, for the thinking overlay's look-back: ?room=&id=&name= -> { ts }
    'GET /api/log/previous': (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      return { ts: room.previousBy(url.searchParams.get('id'), url.searchParams.get('name')) }
    },
    'GET /api/activity': (req, res, url) => {
      const { room } = pick(url.searchParams.get('room'))
      const since = Number(url.searchParams.get('since')) || 0
      const until = Number(url.searchParams.get('until')) || Infinity
      const conv = url.searchParams.get('conv') || null
      return room.activityFor(url.searchParams.get('as'), 5000).filter((r) => r.ts > since && r.ts <= until && (!conv || r.conv === conv)).slice(-(Number(url.searchParams.get('limit')) || 400))
    },
    'POST /api/redact': async (req) => {
      const { room: key, target, reason, blockFiles } = await body(req)
      const { room } = pick(key)
      return room.redact(localHuman(), target, reason, { blockFiles })
    },
    // Delete a message for me: gone from this device's conversation, nobody else told. { room, target, hidden? }
    'POST /api/messages/hide': async (req) => {
      const { room: key, target, hidden } = await body(req)
      const { room } = pick(key)
      need(target, 'which message? pass its id')
      return room.hideMessage(String(target), hidden !== false)
    },
    'POST /api/unblock': async (req) => {
      const { room: key, hash } = await body(req)
      const { room } = pick(key)
      need(hash, 'which file? pass its hash')
      return room.unblockFile(localHuman(), hash)
    },
    'POST /api/react': async (req) => {
      const { room: key, as = localHuman(), target, emoji, on = true } = await body(req)
      need(cfg.participants[as], `${as} is not on this device`)
      need(String(emoji ?? '').trim(), 'which emoji?')
      const { room } = cfg.participants[as].role === 'agent' ? roomForAgent(as, key) : pick(key)
      let id = target
      if (!id || id === 'last') id = [...room.log()].reverse().find((r) => r.kind === 'msg' && r.name !== as)?.id
      need(id, 'nothing to react to')
      return room.react(as, id, String(emoji).trim(), on)
    },
    'POST /api/glossary/learn': async (req) => {
      const { pairs, project } = await body(req)
      return { learned: learn(pairs, project ? String(project) : undefined) }
    },
    'GET /api/settings': () => ({ ...loadSettings(), downloads: app.downloads(), fixes: Object.keys(loadGlossary()).length, speech: sttAvailable() ? MODELS[0].credit : (canTranscribe(cfg) ? 'Whisper (Python service)' : null) }),
    'POST /api/settings': async (req) => {
      const { autofix, downloads } = await body(req)
      // what comes down to this device by itself: { mode: 'all' | 'size' | 'touch', most: bytes }
      if (downloads !== undefined) {
        need(downloads && typeof downloads === 'object', 'downloads: { mode, most }')
        need(downloads.mode === undefined || DOWNLOAD_MODES.includes(downloads.mode), `downloads.mode: ${DOWNLOAD_MODES.join(', ')}`)
        need(downloads.most === undefined || (Number.isFinite(downloads.most) && downloads.most > 0), 'downloads.most: a size in bytes')
        app.setDownloads({ mode: downloads.mode, most: downloads.most })
      }
      return { ...saveSettings(autofix === undefined ? {} : { autofix: !!autofix }), downloads: app.downloads() }
    },
    // with ?project=: the fixes that apply there (the shared ones and the project's own)
    'GET /api/glossary': (req, res, url) => (url?.searchParams.get('project') ? glossaryFor(url.searchParams.get('project')) : loadGlossary()),
    'POST /api/glossary': async (req) => {
      const { from, to, remove } = await body(req)
      const g = loadGlossary()
      const k = String(from ?? '').trim().toLowerCase()
      need(k, 'what does the transcriber write?')
      if (remove) delete g[k]
      else { need(String(to ?? '').trim(), 'what do you mean by it?'); g[k] = String(to).trim() }
      saveGlossary(g)
      return g
    },

    // ---- phone / remote access (managed from this Mac only)
    'GET /api/remote': (req) => {
      need(!isRemote(req), 'manage phone access from the Mac', 403)
      return { tailscale: tailscaleInfo(), remote: remoteURL(cfg), enabled: !!cfg.remote?.enabled, sessions: sessions() }
    },
    'POST /api/remote/enable': async (req) => {
      need(!isRemote(req), 'manage phone access from the Mac', 403)
      const { https } = await body(req)
      cfg.remote = { ...(cfg.remote ?? {}), enabled: true }
      saveConfig(cfg)
      await listenRemote()
      if (https) enableServe(cfg.port)
      return { remote: remoteURL(cfg) }
    },
    'POST /api/remote/pair': async (req) => {
      need(!isRemote(req), 'pair new devices from the Mac', 403)
      const r = remoteURL(cfg)
      need(r, 'turn on phone access first')
      const url = `${r.url}/pair?t=${newPairToken()}`
      return { url, secure: r.secure, qr: await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#ececf1', light: '#00000000' } }) }
    },
    'POST /api/remote/revoke': async (req) => {
      need(!isRemote(req), 'manage phone access from the Mac', 403)
      revokeSession((await body(req)).id)
      return { sessions: sessions() }
    },

    'POST /api/stop': () => { setTimeout(() => process.kill(process.pid, 'SIGTERM'), 100); return { ok: true } },

    // ---- invitations: letting someone into a room, logging a new device in (login.js) ----
    // An invitation is a pearcore:// link, good once, for an hour, approved by the owner when it is used. It is the
    // only link or code a person is ever given (docs/links.md): there is no route that hands out anything else.
    'POST /api/login/offer': async (req) => {
      need(!isRemote(req), 'start this from the device that holds the account', 403)
      // an invitation to one room. A device is no longer signed in with a link made here: the new device shows its
      // own code and this one answers it (login/show there, login/add here; docs/how-a-device-signs-in.md)
      const { room, conv } = await body(req).catch(() => ({}))
      need(room, 'a device signs in by showing its own code: on the new device choose "Sign this device in", then scan or paste that code here')
      const o = await app.login.offer({ room, conv })
      return { ...o, qr: await QRCode.toString(o.code, { type: 'svg', margin: 2, errorCorrectionLevel: 'L', color: { dark: '#000000', light: '#ffffff' } }) }
    },
    // Peers' + (2026-12-08): one invitation for a person. Nothing chosen: a contact (a small space for the two of you,
    // made now); `org`: every project of that organization this device owns; `room` (and `conv`): that project.
    'POST /api/peers/invite': async (req) => {
      need(!isRemote(req), 'start this from the device that holds the account', 403)
      const { org = null, room = null, conv = null } = await body(req).catch(() => ({}))
      const o = await app.login.offer({ org: org || null, room: room || null, conv: conv || null, contact: !org && !room })
      return { ...o, qr: await QRCode.toString(o.code, { type: 'svg', margin: 2, errorCorrectionLevel: 'L', color: { dark: '#000000', light: '#ffffff' } }) }
    },
    // A contact you already have, into every project of an organization you own: no new invitation, they are added
    // with the keys you already know (app.addMember). Answers which projects took them and which did not.
    'POST /api/peers/add-to-org': async (req) => {
      const { name, org } = await body(req)
      need(String(name ?? '').trim(), 'who?'); need(String(org ?? '').trim(), 'which organization?')
      const rooms = [...app.rooms.values()].map((r) => r.room).filter((r) => r.isOwner && !r.closedBy?.() && (r.appInfo?.()?.org ?? null) === org)
      need(rooms.length, `you own no project in "${org}"`)
      const added = []; const failed = []; const justAdded = []
      for (const r of rooms) {
        if (r.participantsList().some((p) => p.name === name && p.status === 'active')) { added.push(r.cfg.name); continue }
        try { await app.addMember(r.topic, name, { skip: justAdded }); added.push(r.cfg.name); justAdded.push(r.topic) } catch (err) { failed.push({ project: r.cfg.name, why: err.message }) }
      }
      return { name, org, added, failed }
    },
    // ---- signing a device in to an account (2026-12-09): the NEW device shows the code, the account's device answers ----
    // On the new device: make (or show again) this device's own sign-in code, see what it is doing, take it away.
    'POST /api/login/show': async (req) => {
      need(!isRemote(req), 'a device shows its own sign-in code', 403)
      return withQr(await app.login.show())
    },
    'GET /api/login/show': async (req) => { const { code, ...v } = app.login.shownView(); return isRemote(req) ? v : withQr({ ...v, code }) },
    'POST /api/login/show/cancel': async (req) => { need(!isRemote(req), 'a device takes its own code away', 403); return app.login.unshow() },
    // An account's device answered (status 'confirm'): this device's own person says yes, that is my account and my
    // device (only then is anything signed and sent), or no.
    'POST /api/login/show/confirm': async (req) => { need(!isRemote(req), 'a device confirms its own sign-in', 403); const { code, ...v } = await app.login.confirm(); return v },
    'POST /api/login/show/refuse': async (req) => { need(!isRemote(req), 'a device refuses its own sign-in', 403); const { code, ...v } = await app.login.refuse(); return v },
    // On the device that holds the account: answer a new device's code (scanned or pasted). Comes back with the
    // request to say yes or no to (`ask`), or `waiting` when the new device has not answered yet (the ask then
    // arrives as a login-ask event), or the reason the new device refused.
    'POST /api/login/add': async (req) => {
      need(!isRemote(req), 'add a device from the device that holds the account', 403)
      const { code, wait } = await body(req)
      need(code, "scan or paste the new device's sign-in code")
      return app.login.add(code, Number.isFinite(wait) ? { wait: Math.max(0, Math.min(60_000, wait)) } : {})
    },
    'GET /api/login/pending': () => ({ invitations: app.login.pending(), asking: app.login.asking() }),
    'POST /api/login/grant': async (req) => { const { topic, wake, agents, back } = await body(req); return app.login.grant(topic, { wake: !!wake, agents: !!agents, back: back !== false }) },
    // what this device is waiting to join (or was refused from, or has just joined), and "Stop asking"
    'GET /api/login/knocks': () => ({ knocks: app.login.knocks() }),
    'POST /api/login/stop': async (req) => { const { topic } = await body(req); return app.login.stopAsking(topic) },
    // the owner lets a guest wake the project's agents, or stops letting them
    'POST /api/members/allow': async (req) => { const { room, name, wake } = await body(req); need(room && name, 'which project, and who?'); return app.setAllow(room, name, { wake: !!wake }) },
    'POST /api/login/deny': async (req) => { const { topic } = await body(req); return app.login.deny(topic) },
    'POST /api/login/cancel': async (req) => { const { topic } = await body(req); return app.login.cancel(topic) },
    'POST /api/login/claim': async (req) => {
      const { code, wait = true } = await body(req)
      need(code, 'paste or scan an invitation (a pearcore:// link)')
      // the app knocks and is answered at once (the knock waits on disk); the CLI waits for the yes
      return app.login.claim(code, { wait: wait !== false })
    },
    // what a pearcore link in a message is, before anything is done with it (a POST: a link is never put in an address)
    'POST /api/link/read': async (req) => { const { link } = await body(req); need(link, 'which link?'); return app.login.describe(link) },
    'GET /api/login': () => ({ pending: app.login.pending() }),
    'GET /api/debug/agent': (req, res, url) => {
      // budget first: an agent over its cap is not woken at all, which looks like silence

      const name = url.searchParams.get('name')
      return [...app.rooms.values()].map(({ room, runners }) => {
        const r = runners.get(name)
        if (!r) return { room: room.cfg.name, hosted: false }
        const w = r.why()
        const over = room.overBudget(name)
        const spent = room.spend()[name]
        return { room: room.cfg.name, hosted: true, bridge: r.bridge.kind, busy: r.busy, listeners: r.listeners?.size ?? 0, state: room.agentState.get(name), overBudget: over, spentToday: spent?.total ?? 0, ...w, triggers: (w.triggers ?? []).map((t) => ({ id: t.id, from: t.name, text: String(t.text).slice(0, 80) })) }
      })
    },
    'GET /api/debug': () => {
      const swarm = app.core.managers.connection.swarmInstance
      return {
        swarmConnections: [...(swarm?.connections ?? [])].map((c) => Buffer.from(c.remotePublicKey).toString('hex').slice(0, 12)),
        peers: [...app.core.managers.sockets.peers.keys()].map((k) => k.slice(0, 12)),
        // which spaces each connected peer says it holds (what we can send them on)
        peerTopics: Object.fromEntries(Object.entries(app.core.managers.sockets.getSnapShot({ sortByPeers: true })).map(([k, v]) => [k.slice(0, 12), v.map((t) => t.slice(0, 8))])),
        spaces: app.cfg.rooms.map((r) => [r.name, r.topic.slice(0, 8)]),
        pcEvents,
        // the rate limit, per device: how many messages of this second, whether it is shut out now, how many of its
        // messages were dropped since the start, and whether it is one of ours (never shut out; admitted-peers.js)
        rateLimit: Object.fromEntries(Object.entries(app.core.managers.throttle?.getSnapShot?.() ?? {}).map(([k, v]) => [k.slice(0, 12), { ...v, admitted: !!app.core.managers.throttle.isExempt?.(k) }])),
        files: Object.fromEntries([...app.rooms.values()].map(({ room }) => [room.cfg.name, app.core.managers.spaceFileList.get(room.topic)])),
        // files a device held and was not listed for, offered again since the start, per project (file-held.js)
        heldOffered: Object.fromEntries([...app.rooms.values()].filter(({ room }) => room.heldOffered).map(({ room }) => [room.cfg.name, room.heldOffered])),
        // what the member lists cost since the start (list-cost.js): lists checked and the time it took, by where
        // they came from; hellos said; signatures checked by kind (`fast`: the ed25519 ones compiled code said yes
        // to, `held`: the ones of a sealed list, not checked again); whether the compiled check and the compiled
        // hash are on (fast-verify.js); and how many lists on disk were opened by their seal or checked whole
        // (list-seal.js)
        lists: { ...listCost(), signatures: sigCounts(), compiled: fastVerifyState(), seals: sealCounts() }
      }
    }
  }
  // A file attachment by (prefix of) its root, from the room's messages.
  function fileAtt (room, root) {
    if (root.length < 8) return null
    for (const r of room.log()) for (const a of r.att ?? []) if (a.kind === 'file' && a.hash.startsWith(root) && !r.redacted) return a
    return null
  }
  // Serve a shared file from disk (fetching it first if needed), with range support for media.
  async function serveFile (req, res, url) {
    const root = url.pathname.slice('/api/file/'.length).split('/')[0]
    const r = app.find(url.searchParams.get('room'))
    const att = r && fileAtt(r.room, root)
    if (!att) { res.writeHead(404); return res.end() }
    if (r.room.blocked().hashes.has(att.hash)) { res.writeHead(410); return res.end('removed from this room') }
    // a file its owner took off this device is not brought back by a page that merely draws it
    if (!r.room.localFile(att.hash) && r.room.store.removedFiles().has(att.hash)) { res.writeHead(404); return res.end('removed from this device') }
    // nor is one this device's rule keeps for a touch (POST /api/fetch is the touch)
    if (r.room.waits(att)) { res.writeHead(404); return res.end('not downloaded') }
    let path
    try { path = await r.room.fetchFile(att) } catch (err) { console.error(`[files] ${att.name} for the page: ${err.message}`); res.writeHead(404); return res.end(err.message) }
    const { statSync, createReadStream } = await import('node:fs')
    const size = statSync(path).size
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
    const headers = { 'content-type': att.mime, 'accept-ranges': 'bytes', 'content-disposition': `${url.searchParams.get('dl') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(att.name)}` }
    if (m) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 })
      return createReadStream(path, { start, end }).pipe(res)
    }
    res.writeHead(200, { ...headers, 'content-length': size })
    createReadStream(path).pipe(res)
  }
  // Serve an attachment; if this device doesn't have it yet, ask the room and wait briefly.
  async function serveBlob (req, res, url) {
    const hash = url.pathname.slice('/api/blob/'.length)
    const r = app.find(url.searchParams.get('room'))
    if (!r || !/^[0-9a-f]{64}$/.test(hash)) { res.writeHead(404); return res.end() }
    const { room } = r
    if (room.blocked().hashes.has(hash)) { res.writeHead(410); return res.end('removed from this room') }
    if (!room.store.hasBlob(hash)) {
      await room.wantBlobs([hash])
      await new Promise((resolve) => {
        const t = setTimeout(done, 10_000)
        function done () { clearTimeout(t); room.off('blob', on); resolve() }
        function on (h) { if (h === hash) done() }
        room.on('blob', on)
      })
    }
    const bytes = room.store.getBlob(hash)
    if (!bytes) { res.writeHead(404); return res.end('not available yet') }
    const total = bytes.length
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '')
    const headers = { 'content-type': url.searchParams.get('mime') || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=31536000, immutable' }
    if (range) {
      const start = range[1] ? Number(range[1]) : 0
      const end = range[2] ? Math.min(Number(range[2]), total - 1) : total - 1
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': end - start + 1 })
      return res.end(bytes.subarray(start, end + 1))
    }
    res.writeHead(200, { ...headers, 'content-length': total })
    res.end(bytes)
  }
  const runners0 = (as, key) => (cfg.participants[as]?.role === 'agent' ? roomForAgent(as, key) : pick(key))

  // The new shell (app/, a Vite build) at /app/: static files out of app/dist, and its index for any
  // path it routes itself. Not built yet → a short page saying how.
  const serveApp = (req, res, url) => {
    const rel = normalize(decodeURIComponent(url.pathname.replace(/^\/app\/?/, ''))).replace(/^(\.\.(\/|$))+/, '')
    let file = resolvePath(APP_DIR, rel)
    if (!file.startsWith(APP_DIR)) { res.writeHead(403); return res.end('no') }
    if (!rel || !existsSync(file) || statSync(file).isDirectory()) file = join(APP_DIR, 'index.html')
    if (!existsSync(file)) {
      res.writeHead(503, { 'content-type': 'text/html' })
      return res.end('<!doctype html><meta charset="utf-8"><body style="font:15px system-ui;padding:40px;background:#09080d;color:#ddd"><h2>The new shell is not built yet</h2><p>Run <code>npm run app:build</code> in the rKeyChat folder (or <code>npm --prefix app run dev</code> while working on it), then reload.</p>')
    }
    const bytes = readFileSync(file)
    res.writeHead(200, { 'content-type': mimeOf(file) + (/\.(html|js|mjs|css|json)$/.test(file) ? '; charset=utf-8' : ''), 'content-length': bytes.length, 'cache-control': file.endsWith('index.html') ? 'no-store' : 'public, max-age=3600' })
    res.end(bytes)
  }

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://x')
    if (req.method === 'GET' && url.pathname === '/pair') {
      const setCookie = redeem(url.searchParams.get('t') ?? '', req)
      if (!setCookie) { res.writeHead(403, { 'content-type': 'text/html' }); return res.end(PAIR_PAGE('That pairing link expired or was already used. Make a new one on the Mac (Settings → Phone).')) }
      res.writeHead(302, { 'set-cookie': setCookie, location: '/' }); return res.end()
    }
    if (!authorized(req)) {
      if (url.pathname.startsWith('/api/')) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"this device isn\'t paired"}') }
      res.writeHead(401, { 'content-type': 'text/html' }); return res.end(PAIR_PAGE('This device isn\'t paired yet. On your Mac, open rKeyChat → Settings (gear) → Phone, and scan the code.'))
    }
    if (req.method === 'GET' && url.pathname.startsWith('/api/blob/')) return serveBlob(req, res, url)
    if (req.method === 'GET' && url.pathname.startsWith('/api/file/')) return serveFile(req, res, url)
    if (req.method === 'GET' && (url.pathname === '/app' || url.pathname.startsWith('/app/'))) return serveApp(req, res, url)
    const route = routes[`${req.method} ${url.pathname}`]
    if (!route) { res.writeHead(404); return res.end('not found') }
    try {
      const out = await route(req, res, url)
      if (out !== undefined && !res.headersSent) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(out))
      }
    } catch (err) {
      if (!res.headersSent) res.writeHead(err.status ?? 500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: err.message }))
    }
  }
  const server = createServer(handler)
  attachLive(server, cfg, authorized)

  // Also listen on this Mac's Tailscale address when phone access is on
  // (plain HTTP over WireGuard; `tailscale serve` provides HTTPS instead).
  let remoteServer = null
  async function listenRemote () {
    const ip = tailscaleInfo().ip
    if (!cfg.remote?.enabled || !ip || remoteServer) return
    remoteServer = createServer(handler)
    attachLive(remoteServer, cfg, authorized)
    await new Promise((resolve) => { remoteServer.once('error', (e) => { console.error('[remote]', e.message); remoteServer = null; resolve() }); remoteServer.listen(cfg.port, ip, resolve) })
  }
  listenRemote()

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(cfg.port, '127.0.0.1', () => resolve({ close: () => { server.close(); remoteServer?.close() } }))
  })
}
