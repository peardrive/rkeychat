// A project agent over the Agent Client Protocol (ACP).
//
// The daemon owns the agent process: it spawns the Claude adapter (`claude-agent-acp`, which
// drives Claude Code through the Agent SDK under the Mac's own Claude login), opens one ACP
// session per room in the project folder, and for each due turn sends `session/prompt` with
// what renderTurn produced. The reply streams back as `session/update` notifications; the
// final text is posted by the runner. Compared with the stream-json bridge (ClaudeProcess):
// the agent's permission questions arrive here as JSON-RPC requests and are answered from
// the seat's tool list (src/tools.js) instead of being refused blind; a person's message
// during a turn can cancel it (`session/cancel`) and re-prompt; the session is resumed by id
// (`session/load`) after an idle stop or a daemon restart; and the same bridge can later
// drive any other ACP agent (Codex, Goose, a Hermes adapter) by changing the command.
//
// Never bypass: the session mode is the seat's permissionMode (default acceptEdits), and a
// request for `bypassPermissions` is turned into acceptEdits. Our `auto` is not Claude Code's: the session runs
// acceptEdits and #permission answers yes to whatever the deny rules do not refuse, for as long as the grant lasts
// (src/seat-settings.js autoState: the seat's minutes and turns, and the room's cap).
//
// What the tool list does not settle is asked of a person (2026-11-22, Guy's memo): the ask goes into the
// conversation as a signed record, one of the owner's own devices answers it (an account-gated control), and the
// answer comes back here as the agent's choice. An ask waits (2026-11-27: a day by default, not ten minutes); only then is it
// set aside as a refusal. "Allow for this project" answers stand as grants (src/grants.js, room.grants()).
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { Readable, Writable } from 'node:stream'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { client, ndJsonStream } from '@agentclientprotocol/sdk'
import { resolveTools } from './tools.js'

// The program that runs the agent is gone from where this app started (the app was moved or updated while running)
export const MOVED = (path) => `rKeyChat was moved or replaced while it was running (${path} is no longer there): quit rKeyChat and open it again`
import { grantFor, holdsForbidden, isForbidden, lex, readOnlyCommand } from './grants.js'
import { agentSession, sessionKeyOf } from './config.js'
import { MAIN } from './proto.js'
import { autoState } from './seat-settings.js'
import { seatEnv } from './agent-env.js'

// Keep ACP project agents warm across conversations (docs/agent-always-ready.md: park only after 14 days idle).
const IDLE_MS = Number(process.env.RKEYCHAT_ACP_IDLE_MS) || 14 * 24 * 60 * 60_000
export const ASK_TIMEOUT_MS = 24 * 60 * 60_000 // the default; the runner's askMinutes() says what applies
const TURN_TIMEOUT_MS = 20 * 60_000
const require = createRequire(import.meta.url)

// The adapter's entry point, run with this daemon's node (it needs Node 22+).
export function adapterPath () {
  return join(dirname(require.resolve('@agentclientprotocol/claude-agent-acp/package.json')), 'dist', 'index.js')
}

// Resolve Hermes Agent's ACP server command + args (`hermes-acp`, or `hermes [--profile P] acp`).
export function hermesAcpCommand (profile = null) {
  const cleanProfile = typeof profile === 'string' && profile.trim() ? profile.trim() : null
  if (cleanProfile) {
    const hermesBin = [
      process.env.HERMES_BIN,
      join(homedir(), '.local', 'bin', 'hermes'),
      join(homedir(), 'Ai', 'Hermes', 'hermes-agent', 'venv', 'bin', 'hermes')
    ].find((p) => p && existsSync(p)) ?? 'hermes'
    return { command: hermesBin, args: ['--profile', cleanProfile, 'acp'] }
  }
  const acpBin = [
    process.env.HERMES_ACP_BIN,
    join(homedir(), 'Ai', 'Hermes', 'hermes-agent', 'venv', 'bin', 'hermes-acp'),
    join(homedir(), '.local', 'bin', 'hermes-acp')
  ].find((p) => p && existsSync(p))
  if (acpBin) return { command: acpBin, args: [] }
  const hermesBin = [
    process.env.HERMES_BIN,
    join(homedir(), '.local', 'bin', 'hermes')
  ].find((p) => p && existsSync(p)) ?? 'hermes'
  return { command: hermesBin, args: ['acp'] }
}

// The environment a child that must be plain Node gets. Inside the desktop app the daemon's `process.execPath` is
// the app itself, which would open a second window instead of running a script: ELECTRON_RUN_AS_NODE makes it
// behave as node (2026-11-24: the packaged app had never started an agent; from a terminal it always had).
export function nodeEnv (env) {
  if (process.versions?.electron) env.ELECTRON_RUN_AS_NODE = '1'
  return env
}

export class AcpProcess {
  constructor ({ name, room, conv = MAIN, participant, bridge, system, onActivity, onAsk, askMinutes, env }) {
    this.name = name
    this.room = room
    this.conv = conv
    this.p = participant
    this.bridge = bridge // { kind: 'claude', via: 'acp', dir, permissionMode?, tools?, model?, provider?, command? }
    this.system = system
    this.onActivity = onActivity ?? (() => {})
    // ask a person: ({ tool, what, input, options }) → Promise<{ choice, by, device } | null>; without it, refused
    this.onAsk = onAsk ?? null
    this.askMinutes = askMinutes ?? (() => ASK_TIMEOUT_MS / 60_000) // how long that wait is, for the words
    // extra environment for the adapter (the seat's provider: ANTHROPIC_BASE_URL and token); a throw here stops
    // the turn with its message instead of running on the login by mistake
    this.env = env ?? (() => ({}))
    this.child = null
    this.cx = null // ClientContext once connected
    this.sessionId = null
    this.pending = null // { resolve, reject, timer, text, reply, usage, retried }
    this.loading = false // replaying history on session/load: ignore those updates
    this.failures = 0
    this.stderr = []
    this.retireAfterTurn = false
    this.rules = resolveTools(bridge.tools, bridge.dir)
  }

  get alive () { return !!this.child }
  get sessionKey () { return sessionKeyOf(this.room.topic, this.conv) }
  #isHermes () { return this.bridge.engine === 'hermes' || /hermes/i.test(String(this.bridge.command ?? '')) }
  #label () { return this.#isHermes() ? (this.bridge.profile ? `Hermes (${this.bridge.profile})` : 'Hermes') : 'Claude Code' }

  // ---- lifecycle ----

  async #connect () {
    const env = { ...process.env }
    for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_SESSION')) delete env[k]
    // the seat's provider (or nothing: the login), and its model as the session's default; the model is also set
    // on the session once open, so a change takes effect without a restart
    Object.assign(env, this.env())
    // its own room and seat, for the `rkeychat` it runs in its shell (src/agent-env.js)
    Object.assign(env, seatEnv({ room: this.room.topic, roomName: this.room.cfg?.name, name: this.name, conv: this.conv }))
    const isHermes = this.#isHermes()
    if (!isHermes) {
      if (this.bridge.model) env.ANTHROPIC_MODEL = this.bridge.model; else delete env.ANTHROPIC_MODEL
    } else {
      env.HERMES_ACP_APPROVAL_TIMEOUT = String(Math.max(60, Math.round(this.askMinutes() * 60)))
    }
    let command = this.bridge.command ?? null
    let args = this.bridge.args ?? null
    if (!command && this.bridge.engine === 'hermes') {
      const h = hermesAcpCommand(this.bridge.profile)
      command = h.command
      args = h.args
    }
    const useBuiltinClaude = !command
    if (useBuiltinClaude) {
      command = process.execPath
      // the app's own program runs the agent; if the app was moved or replaced while running, that path is gone and
      // every start fails the same way: say what to do instead of "spawn … ENOENT"
      if (!existsSync(command)) throw new Error(MOVED(command))
      args = [adapterPath()]
      nodeEnv(env)
    } else {
      args = args ?? []
    }
    const child = spawn(command, args, { cwd: this.bridge.dir, env, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    this.stderr = []
    child.stderr.on('data', (d) => { this.stderr.push(String(d)); if (this.stderr.length > 40) this.stderr.shift() })
    child.on('error', (err) => this.#gone(`could not start the agent: ${err.message}`))
    child.on('exit', (code, sig) => this.#gone(code === 0 || sig === 'SIGTERM' ? null : `agent exited (${code ?? sig}): ${this.stderr.join('').trim().split('\n').slice(-3).join(' | ') || 'no stderr'}`))

    const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout))
    const app = client({ name: `rkeychat:${this.name}` })
      .onRequest('session/request_permission', ({ params }) => this.#permission(params))
      .onNotification('session/update', ({ params }) => this.#update(params))
      .onNotification('*', () => {}) // auth status and other extension notices
    const ready = new Promise((resolve, reject) => {
      app.connectWith(stream, async (cx) => {
        this.cx = cx
        resolve()
        await new Promise((r) => { this.release = r }) // hold the connection until stop()
      }).catch(reject)
    })
    await ready
    await this.cx.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {}, // no fs/terminal here: the agent uses its own tools, we only answer permissions
      clientInfo: { name: 'rkeychat', version: '0' }
    })
  }

  async #open () {
    await this.#connect()
    const cwd = this.bridge.dir
    const systemPrompt = this.system ? { mode: 'append', content: [{ type: 'text', text: this.system }] } : undefined
    const saved = agentSession(this.p, this.sessionKey)
    let sessionId = null
    if (saved) {
      try {
        this.loading = true
        await this.cx.request('session/load', { sessionId: saved, cwd, mcpServers: [], ...(systemPrompt ? { systemPrompt, _meta: { systemPrompt } } : {}) })
        sessionId = saved
      } catch (err) {
        this.onActivity(`the saved session could not be resumed (${String(err?.message ?? err).slice(0, 80)}); starting a fresh one`)
        agentSession(this.p, this.sessionKey, null)
      } finally { this.loading = false }
    }
    if (!sessionId) {
      const res = await this.cx.request('session/new', { cwd, mcpServers: [], ...(systemPrompt ? { systemPrompt, _meta: { systemPrompt } } : {}) })
      sessionId = res.sessionId
      agentSession(this.p, this.sessionKey, sessionId)
    }
    this.sessionId = sessionId
    const mode = await this.setMode(this.bridge.permissionMode, { quiet: true })
    if (this.bridge.model) await this.setModel(this.bridge.model, { quiet: true })
    this.onActivity(`${saved && sessionId === saved ? 'resumed' : 'started'} ${this.#label()} over ACP in ${cwd} (session ${sessionId.slice(0, 8)}, ${mode}${this.bridge.model ? `, ${this.bridge.model}` : ''}${this.bridge.provider ? `, via ${this.bridge.provider}` : ''})`)
  }

  // The permission mode, applied to the open session (`session/set_mode`); the next open applies the bridge's.
  // Never bypass: asked for it, the seat runs acceptEdits and says so. Auto runs acceptEdits in the session and is
  // answered here (#permission).
  async setMode (wanted, { quiet = false } = {}) {
    let mode = wanted ?? 'acceptEdits'
    if (mode === 'bypassPermissions') mode = 'acceptEdits'
    const session = mode === 'auto' ? 'acceptEdits' : mode
    if (this.cx && this.sessionId) {
      try {
        await this.cx.request('session/set_mode', { sessionId: this.sessionId, modeId: session })
        if (!quiet) this.onActivity(`permission mode: ${mode}${mode === 'auto' ? ' (this device answers yes; the deny rules still refuse)' : ''}`)
      } catch (err) { this.onActivity(`could not set mode ${mode}: ${err?.message ?? err}`) }
    }
    return mode
  }

  // Is the seat in Auto with a grant that still stands? When the grant has run out the room is told, so the host
  // puts the seat back in the mode it had (daemon.js #autoOver), and this call is asked of a person as usual.
  #autoAllows () {
    if (this.bridge.permissionMode !== 'auto') return false
    // a turn started by a guest's message: the owner answers every ask (agents.js, guestTurn)
    if (this.guestTurn?.length) return false
    const st = autoState(this.bridge.auto ?? { since: Date.now(), used: 0 }, this.room.autoCap?.() ?? null)
    if (st.over) { this.room.emit('auto-over', { name: this.name, why: st.over }); return false }
    return true
  }

  // The model, applied to the open session (`session/set_config_option` "model"); null is the login's default.
  async setModel (model, { quiet = false } = {}) {
    if (!this.cx || !this.sessionId) return
    try {
      await this.cx.request('session/set_config_option', { sessionId: this.sessionId, configId: 'model', value: model ?? 'default' })
      if (!quiet) this.onActivity(`model: ${model ?? 'default'}`)
    } catch (err) { this.onActivity(`could not set the model ${model ?? 'default'}: ${err?.message ?? err}`) }
  }

  // One turn in, one reply out: { reply, usage, cancelled }. Rejects if the agent dies or the
  // turn times out; the runner marks the seat as errored and the next poke tries again.
  prompt (text, { human = false } = {}) {
    if (this.pending) return Promise.reject(new Error('a turn is already in flight'))
    if (human) this.failures = 0
    if (this.failures >= 3 && Date.now() - (this.lastFailAt ?? 0) < 5 * 60_000) return Promise.reject(new Error('the agent keeps failing; backing off for five minutes'))
    return new Promise((resolve, reject) => {
      const pend = { resolve, reject: (e) => { this.lastFailAt = Date.now(); reject(e) }, timer: null, text, reply: '', usage: null, retried: false }
      this.#send(pend).catch((err) => { if (this.pending === pend) this.pending = null; pend.reject(err) })
    })
  }

  async #send (pend) {
    this.pending = pend
    clearTimeout(this.idleTimer)
    if (!this.child) await this.#open()
    if (this.pending !== pend) return // stopped while opening
    pend.timer = setTimeout(() => this.stop('turn timed out'), TURN_TIMEOUT_MS)
    const res = await this.cx.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text: pend.text }] })
    if (this.pending !== pend) return
    this.pending = null
    clearTimeout(pend.timer)
    const u = res.usage
    const usage = u || pend.usage
      ? { model: pend.usage?.model ?? this.bridge.model ?? (this.#isHermes() ? 'hermes' : 'claude'), in: u?.inputTokens, out: u?.outputTokens, cacheRead: u?.cachedReadTokens, cacheWrite: u?.cachedWriteTokens, costUsd: pend.usage?.costUsd }
      : null
    this.failures = 0
    if (this.retireAfterTurn) { this.retireAfterTurn = false; this.stop('idle') } else this.#armIdle()
    pend.resolve({ reply: pend.reply, usage, cancelled: res.stopReason === 'cancelled', stopReason: res.stopReason })
  }

  // A person spoke while a turn was running: stop the turn now. The prompt resolves with
  // cancelled: true and the runner renders a new turn that carries both messages.
  //
  // Not while the turn waits on a person's answer to an ask: the agent cannot stop until that answer comes, and the
  // person who spoke is most likely answering the agent; the message is taken up by the next turn. And once per turn:
  // the runner pokes on every change in the room, and this line is itself a change (2026-11-27: a reply written
  // while an ask was open cancelled the same turn 2,000 times a second and the Mac app stopped answering).
  cancel () {
    if (!this.pending || !this.cx || !this.sessionId) return false
    if (this.asking || this.pending.cancelled) return false
    this.pending.cancelled = true
    this.cx.notify('session/cancel', { sessionId: this.sessionId }).catch(() => {})
    this.onActivity('interrupted: a person spoke; answering the newer message instead')
    return true
  }

  stop (why = 'stopped') {
    const c = this.child
    if (!c) return
    this.child = null
    clearTimeout(this.idleTimer)
    try { this.release?.() } catch {}
    try { c.stdin.end() } catch {}
    const t = setTimeout(() => { try { c.kill('SIGKILL') } catch {} }, 3000); t.unref?.()
    try { c.kill('SIGTERM') } catch {}
    this.cx = null
    if (why !== 'idle') this.onActivity(`${this.#label()} (ACP) ${why}`)
    if (this.pending) { const p = this.pending; this.pending = null; clearTimeout(p.timer); p.reject(new Error(why)) }
  }

  #gone (error) {
    const pend = this.pending; this.pending = null
    this.child = null; this.cx = null
    clearTimeout(this.idleTimer)
    try { this.release?.() } catch {}
    if (!pend) return
    clearTimeout(pend.timer)
    this.failures++
    pend.reject(new Error(error ?? 'the agent stopped before answering'))
  }

  #armIdle () {
    clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => { if (!this.pending) this.stop('idle') }, IDLE_MS)
    this.idleTimer.unref?.()
  }

  // ---- what comes back ----

  #update ({ sessionId, update: u }) {
    if (this.loading || sessionId !== this.sessionId || !u) return
    const pend = this.pending
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
        if (pend && u.content?.type === 'text') pend.reply += u.content.text
        break
      case 'tool_call': {
        const tool = u._meta?.claudeCode?.toolName ?? u.name ?? u.kind
        const what = summarize(u.rawInput) || (u.title && u.title !== 'Terminal' ? u.title : '')
        if (what) this.onActivity(`${tool}: ${what}`)
        break
      }
      case 'tool_call_update':
        if (u.status === 'failed') this.onActivity(`a tool call failed: ${String(firstText(u.content) ?? u.rawOutput ?? '').slice(0, 100)}`)
        break
      case 'usage_update':
        if (pend) {
          pend.usage ??= {}
          if (u._meta?.['_claude/model']) pend.usage.model = u._meta['_claude/model']
          if (u.cost?.amount != null) pend.usage.costUsd = u.cost.amount
        }
        break
      default:
    }
  }

  // The agent asks whether it may use a tool. Claude Code has already allowed what the
  // mode covers (edits inside the folder under acceptEdits, read-only commands); what
  // reaches here is the rest. The seat's tool list decides what it can (allow rules, deny
  // rules); what it does not cover is asked of a person through the room, and the answer
  // picked from the agent's own options. No answer in time is a refusal.
  async #permission ({ toolCall, options }) {
    const tool = toolCall?._meta?.claudeCode?.toolName ?? toolCall?.name ?? (toolCall?.kind === 'execute' ? 'Bash' : '')
    const input = toolCall?.rawInput ?? (tool === 'Bash' && toolCall?.title ? { command: toolCall.title } : {})
    const what = summarize(input) || toolCall?.title || tool
    const pick = (kinds) => options?.find((o) => kinds.includes(o.kind)) ?? null
    const answer = (choice) => choice ? { outcome: { outcome: 'selected', optionId: choice.optionId } } : { outcome: { outcome: 'cancelled' } }
    // the seat's list plus what the owner granted this project (signed controls and asks answered "for this project")
    const rules = { allow: [...this.rules.allow, ...(this.room.grants?.(this.bridge.dir) ?? []).map((g) => g.rule)], deny: this.rules.deny }
    const j = judge(rules, tool, input, this.bridge.dir)
    let v = j.verdict
    if (j.forbidden) this.onActivity(`refused ${tool}: ${what} (a place no agent reads: keys, the business folders)`)
    if (v === 'ask' && this.#autoAllows()) {
      this.onActivity(`allowed (auto) ${tool}: ${what}`)
      return answer(pick(['allow_once', 'allow_always']))
    }
    if (v === 'ask' && this.onAsk) {
      this.onActivity(`asks for ${tool}: ${what}`)
      let a = null
      // the turn's own clock stops while a person is asked: the wait is theirs, not the agent's
      const pend = this.pending
      if (pend?.timer) clearTimeout(pend.timer)
      try {
        this.asking = true
        const g = j.noAlways ? null : grantFor(tool, input, this.bridge.dir, j)
        a = await this.onAsk({ tool, what: this.guestTurn?.length ? `${what} (asked for ${this.guestTurn.join(', ')})` : what, input: summarizeFull(input), options: (options ?? []).map((o) => ({ id: o.optionId, kind: o.kind, name: o.name })), rule: g?.rule, ruleLabel: g?.label })
      } catch (err) { this.onActivity(`could not ask: ${err?.message ?? err}`) } finally {
        this.asking = false
        if (pend && this.pending === pend) pend.timer = setTimeout(() => this.stop('turn timed out'), TURN_TIMEOUT_MS)
      }
      if (a?.choice) {
        const chosen = options?.find((o) => o.kind === a.choice) ?? pick(a.choice.startsWith('allow') ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always'])
        this.onActivity(`${a.choice.startsWith('allow') ? 'allowed' : 'refused'} by ${a.by ?? 'the owner'}${a.device ? ` (${a.device})` : ''}${a.choice.endsWith('always') ? ', always' : ''}: ${tool}: ${what}`)
        return answer(chosen)
      }
      this.onActivity(`nobody answered in ${waitWords(this.askMinutes())}: set aside ${tool}: ${what}`)
      v = 'deny'
    }
    const allowed = v === 'allow'
    // a forbidden place was already said above; "nobody to ask" is only true when an ask had nowhere to go
    if (v !== 'ask' && !j.forbidden) this.onActivity(`${allowed ? 'allowed' : 'refused'} ${tool}: ${what}`)
    else if (v === 'ask') this.onActivity(`refused ${tool}: ${what} (nobody to ask)`)
    return answer(allowed ? pick(['allow_once', 'allow_always']) : pick(['reject_once', 'reject_always']))
  }
}

// What the seat's tool list (and the project's grants, merged into `allow`) says about one call: 'allow' (an allow
// rule covers it, no deny rule hits), 'deny' (a deny rule hits, a forbidden place is named, or an empty command), or
// 'ask' (nothing in the list speaks to it: a person decides).
export function verdict (rules, tool, input = {}, dir = process.cwd()) {
  return judge(rules, tool, input, dir).verdict
}

// The same, with what an ask needs: `unreadable` (the paths a read named that nothing opens) and `blockers` (the
// parts of a command no rule allows), from which the card's "Allow for this project" rule is made (src/grants.js);
// `noAlways` when no standing rule should be offered (a walk through a folder that holds a forbidden one).
export function judge ({ allow = [], deny = [] } = {}, tool, input = {}, dir = process.cwd()) {
  const ask = (extra = {}) => ({ verdict: 'ask', ...extra })
  if (!tool) return { verdict: 'deny' }
  const paths = pathsOf(input, dir)
  if (paths.some((p) => isForbidden(p, dir))) return { verdict: 'deny', forbidden: true }
  if (deny.some((r) => ruleHits(r, tool, input, paths, dir))) return { verdict: 'deny' }
  // readable: inside the project (the agent's own folder), or under a Read rule (a bare `Read` in an explicit list
  // means anywhere; the lab preset names its folders instead)
  const readable = (p) => p === dir || p.startsWith(dir + '/') || (allow.some((r) => /^(Read|Edit)\b/.test(r) && ruleHits(r, 'Read', {}, [p], dir)) && !deny.some((r) => ruleHits(r, 'Read', {}, [p], dir)))
  if (['Read', 'Grep', 'Glob', 'LS'].includes(tool)) {
    if (!paths.length) return { verdict: 'allow' } // the project folder
    if (tool !== 'Read' && paths.some((p) => holdsForbidden(p, dir))) return ask({ noAlways: true })
    const unreadable = paths.filter((p) => !readable(p))
    return unreadable.length ? ask({ unreadable }) : { verdict: 'allow' }
  }
  if (tool === 'Bash') {
    const cmd = String(input.command ?? '')
    const ro = readOnlyCommand(cmd, dir)
    if (ro) {
      if (ro.paths.some((p) => isForbidden(p, dir))) return { verdict: 'deny', forbidden: true }
      if (ro.walks.some((p) => holdsForbidden(p, dir))) return ask({ noAlways: true })
      const unreadable = [...new Set(ro.paths.filter((p) => !readable(p)))]
      return unreadable.length ? ask({ unreadable }) : { verdict: 'allow' }
    }
    // not a plain read: still never one that names a forbidden place
    const ws = lex(cmd)?.filter((w) => typeof w === 'string') ?? cmd.split(/\s+/)
    for (const w of ws) {
      const v = w.replace(/^--?[A-Za-z-]+=/, '')
      if ((v.includes('/') || v.startsWith('~')) && isForbidden(expandPath(v, dir), dir)) return { verdict: 'deny', forbidden: true }
    }
    const parts = cmd.split(/\s*(?:&&|\|\||;|\||\n)\s*/).map((x) => x.trim()).filter(Boolean)
    if (!parts.length) return { verdict: 'deny' }
    const blockers = parts.filter((part) => !allow.some((r) => ruleHits(r, tool, { command: part }, [], dir)))
    return blockers.length ? ask({ blockers }) : { verdict: 'allow' }
  }
  return allow.some((r) => ruleHits(r, tool, input, paths, dir)) ? { verdict: 'allow' } : ask()
}

function expandPath (p, dir) {
  if (p === '~') return homedir()
  if (p.startsWith('~/')) return join(homedir(), p.slice(2))
  if (p.startsWith('$HOME/')) return join(homedir(), p.slice(6))
  return resolve(dir, p)
}

// ---- the seat's tool list, applied to one tool call ----

// Claude Code permission-rule syntax, as src/tools.js spells it: `Tool`, `Tool(prefix:*)`
// (Bash: the command starts with `prefix`), `Tool(path glob)` (Read/Grep/Glob/Edit/Write: the
// path matches; `//x` is absolute, `~/x` is under home, `/x` is under the project folder,
// anything else is relative to it). A command joined with && || ; | must have every part
// allowed. Deny rules win.
export function permitted (rules, tool, input = {}, dir = process.cwd()) {
  return judge(rules, tool, input, dir).verdict === 'allow'
}

// As in Claude Code: a `Read` rule covers every built-in tool that reads files, an `Edit`
// rule every one that edits them.
const FAMILY = { Read: ['Read', 'Grep', 'Glob', 'LS'], Edit: ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] }

function ruleHits (rule, tool, input, paths, dir) {
  const m = /^([A-Za-z_]+)(?:\((.*)\))?$/.exec(String(rule).trim())
  if (!m) return false
  if (m[1] !== tool && !(FAMILY[m[1]] ?? []).includes(tool)) return false
  const arg = m[2]
  if (arg == null || arg === '') return true // bare tool name: any use
  if (tool === 'Bash') {
    const cmd = String(input.command ?? '').trim()
    if (arg.endsWith(':*')) { const prefix = arg.slice(0, -2); return cmd === prefix || cmd.startsWith(prefix + ' ') }
    return cmd === arg
  }
  const re = globRe(rulePath(arg, dir))
  return paths.some((p) => re.test(p))
}

function rulePath (arg, dir) {
  if (arg.startsWith('//')) return arg.slice(1)
  if (arg.startsWith('~/')) return join(homedir(), arg.slice(2))
  if (arg.startsWith('/')) return join(dir, arg)
  return join(dir, arg)
}

function pathsOf (input, dir) {
  const out = []
  for (const k of ['file_path', 'path', 'notebook_path', 'directory']) if (typeof input?.[k] === 'string') out.push(expandPath(input[k], dir))
  // a Glob pattern that starts outside the project reads from where its fixed part ends
  const pat = input?.pattern
  if (typeof pat === 'string' && /^(\/|~\/|\$HOME\/)/.test(pat) && input.path === undefined) {
    const g = pat.search(/[*?[{]/)
    out.push(dirname(expandPath(g < 0 ? pat : pat.slice(0, g) + 'x', dir)))
  }
  return out
}

// `*` within a segment, `?` one character, `**` any run of segments: `a/**` covers `a` itself
// and everything under it, `**/b` covers `b` at any depth.
function globRe (glob) {
  let s = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '/' && glob.startsWith('**', i + 1) && (i + 3 === glob.length || glob[i + 3] === '/')) {
      s += i + 3 === glob.length ? '(?:/.*)?' : '(?:/.*)?'; i += 2; if (glob[i + 1] === '/') i++
    } else if (c === '*' && glob[i + 1] === '*') {
      s += '.*'; i++; if (glob[i + 1] === '/') { s += '(?:/)?'; i++ }
    } else if (c === '*') s += '[^/]*'
    else if (c === '?') s += '[^/]'
    else s += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${s}$`)
}

const waitWords = (min) => min >= 120 ? `${Math.round(min / 60)} hours` : `${min} minutes`

function summarize (input) {
  if (!input || typeof input !== 'object') return ''
  const s = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.query ?? input.description ?? (Object.keys(input).length ? JSON.stringify(input) : '')
  return String(s).replace(/\s+/g, ' ').slice(0, 100)
}

// the whole input, for the person reading an ask (a command in full, a file and the text it would get)
function summarizeFull (input) {
  if (!input || typeof input !== 'object') return ''
  if (typeof input.command === 'string') return input.command.slice(0, 2000)
  try { return JSON.stringify(input, null, 1).slice(0, 2000) } catch { return '' }
}

function firstText (content) {
  for (const c of content ?? []) {
    const t = c?.content?.text ?? c?.text
    if (typeof t === 'string') return t
  }
  return null
}
