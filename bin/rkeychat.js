#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { spawn, execFile } from 'node:child_process'
import { openSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { seatOptions, seatRefusal } from '../src/agent-env.js'
import { loadConfig, saveConfig, newConfig, addParticipant, migrate, dataDir, newIdentity, accountSigner, unusableConfig, startAsNewDevice } from '../src/config.js'

// A CLI whose reader walked away (`| head`, bin/wait-once.sh) should stop
// quietly rather than dump an unhandled EPIPE.
process.stdout.on('error', (err) => { if (err.code === 'EPIPE') process.exit(0) })

const USAGE = `rkeychat — a room for you and your agents, on pearcore + rKey

  rkeychat                     where am I, what's next
  rkeychat open                open the GUI in your browser

daemon
  rkeychat start [--background] [--create ROOM]
  rkeychat stop

rooms
  rkeychat rooms                       list rooms
  rkeychat room create NAME            new room (you own it); --space: on the new model (docs/rooms-on-spaces.md)
  rkeychat invite [--room R]           owner: make an invitation to a room: a pearcore:// link, good once, for an hour
  rkeychat room join LINK              use an invitation; waits until the owner approves
  rkeychat invitations [grant|deny|cancel TOPIC]   what is outstanding, and who is waiting on you

sign a device in to your account       (the NEW device shows the code; a device that holds the account answers it)
  rkeychat login [--yes]               on the new device: show its sign-in code (a QR and a link); when a device answers,
                                       it shows who (the account, its key, the device, its key) and asks y/N before
                                       anything is signed; --yes answers yes by itself (a box nobody sits at)
  rkeychat login confirm|refuse        that answer, from another terminal
  rkeychat login cancel                take the code away
  rkeychat device add LINK [--yes] [--with-agents] [--leave-locked]
                                       on the account's device: answer that code; shows who asks, --yes says yes at once.
                                       The device and its person are signed in; --with-agents also puts the agents that
                                       run on it into every project of the account (without it they stay where they are).
                                       A device that signs in again brings back the agents that were locked out with
                                       it, in the projects they were in; --leave-locked leaves them out

leave an account                       (from either side; the way back is always a new sign-in, with no wait)
  rkeychat account                     where this device stands: holds the account key, signed in, or left
  rkeychat account move plan           the device that held the account key is lost: what a move to a key on THIS
                                       device would carry. Nothing is written.
  rkeychat account move start --retire NAME
                                       make the move. NAME: the device the lost key is on, typed by hand. Every
                                       project of the account gets a new member list under this device's key; the
                                       old lists and every record stay. Your other devices each ask their person.
  rkeychat account move answer --follow | --refuse
                                       on another device of the account: "was this you?" Follow the move (with the
                                       agents that run here), or "it was not me".
  rkeychat account key-change WHO --allow [--proofs code,call,person,channel] | --refuse | --undo
                                       another person's account moved to a new key: let it in, with what you
                                       checked (the six digits read to you are "code"), or refuse it.
  rkeychat logout [--keep-agents]      on a signed-in device: sign it out. Its projects of that account go from this
                                       device (the folders stay); the device that holds the account key writes it down.
                                       The agents that run here are locked out with it; --keep-agents asks the account
                                       to keep them (the answer is given there: rkeychat device agents NAME keep)
  rkeychat device list                 on the account's device: its devices, the ones that left, and their agents
  rkeychat device remove NAME [--keep-agents]
                                       on the account's device: take a device out of the account, in every project.
                                       Everything that runs on it goes with it, at once: its agents are locked out
                                       too. --keep-agents: they stay in their projects, and the device with them there
  rkeychat device agents NAME keep     the agents of a device that left are back in their projects, at once
  rkeychat device agents NAME lock     ...and locked out again. Neither waits, neither is final

talk                                   (--room R picks the room; default: the first. An agent this device started
                                       speaks in its own room under its own name; any other agent names both:
                                       --room R --as NAME, or the command refuses)
  rkeychat send [--as NAME] TEXT...    post (agents: answers the turn they were given)
  rkeychat send --as NAME --pass       stay silent on the current turn
  rkeychat send --voice TEXT...        mark as dictated (applies the glossary fixes)
  rkeychat models install              download the speech model (Parakeet v3, ~490 MB)
  rkeychat glossary [add HEARD MEANT | rm HEARD]   dictation fixes, e.g. add "pair core" pearcore
  rkeychat log [N] | status
  rkeychat wait --as NAME [--once]     stream turns for a CLI agent (--once: exit after one; Claude Code wants this)
  rkeychat react [--as NAME] [TARGET|last] EMOJI [--off]   react to a message (never wakes anyone)
  rkeychat activity --as NAME TEXT     report what an agent is doing (people can watch; agents never read it)

agents
  rkeychat add NAME [--hermes URL --key KEY]   add an agent on this device
  rkeychat agent init NAME [--dir DIR] [--acp] [--engine claude|hermes] [--profile P]  a project agent: this folder gets its own seat (key in DIR/.rkeychat, run by the daemon)
  rkeychat agent list                          project and device agents, with their rooms and session ids
  rkeychat agent tools NAME lab|none|RULES     what a project agent may do without asking (default lab: git, npm, node, rkeychat, read-only shell, reading the folders beside it)
  rkeychat agent via NAME acp|cli              how the daemon drives it: acp (Agent Client Protocol: permissions answered from the tool list, a person interrupts a turn) or cli (claude -p); init takes --acp
  rkeychat agent engine NAME claude|hermes [--profile P]   switch a project agent's ACP engine (Hermes uses ACP + shares your Hermes memory/models; --profile isolates one)
  rkeychat control pause|resume [AGENT]        everyone, or one agent
  rkeychat control limit AGENT N               max posts per human message (0 = no limit)
  rkeychat control rounds N                    rounds per human message, standing (0 = the default 3)
  rkeychat control extend N | until HOURS | unlimited | reset
  rkeychat control auto [--minutes N] [--turns N] | auto off   the room's cap on a seat's Auto (both empty = none)
  rkeychat send --file PATH [TEXT]         share a file by hash (any size); rkeychat files lists them, rkeychat get ROOT fetches one
  rkeychat send --conv ID TEXT...          post into one conversation of the room (default: the one the answered message is in, else main)
  rkeychat convs [--room R]                the room's conversations; rkeychat convs new TITLE | rename ID TITLE | archive ID | unarchive ID
  rkeychat project init [DIR] [--name N] [--agent SEAT]   a folder becomes a project: a room bound to it, with its own seat over ACP
  rkeychat room remove NAME                take a room off this device (its seat and records go; the folder stays)
  rkeychat notes share ID --room ROOM      share a saved debug note into a room (its files by hash, no agent turn)
  rkeychat notes pull LINK                 read another device's notes by its notes link (they must have rKeyChat open)
  rkeychat notes follow LINK               keep fetching that device's notes whenever it is heard from (pull follows too)
  rkeychat notes unfollow DEVICE           stop following a device's notes
  rkeychat asks [--room R]                 what agents wait on a person for; answer: rkeychat answer ASK allow|deny [--always]
  rkeychat agent ask-minutes NAME|all N    how long an ask waits for a person (1–1440 min; default 1440, a day)
  rkeychat agent mode NAME default|acceptEdits|plan|auto [--minutes N] [--turns N]   default = ask; auto = this device says yes (deny rules still refuse), for N minutes / turns or until switched; never bypass; live
  rkeychat agent model NAME MODEL|default [--provider P|claude]   which model answers, and from where (the login, or a provider below)
  rkeychat provider [list]                 providers on this device (an Anthropic-shaped API bought elsewhere: PPQ, a gateway)
  rkeychat provider set NAME URL [--token-stdin]   e.g. rkeychat provider set ppq https://api.ppq.ai --token-stdin < key.txt (the token is kept, never printed)
  rkeychat provider rm NAME
  rkeychat notes [ID]                      debug notes: what was recorded while using the app (Settings -> Debug mode)
  rkeychat identity [new NAME]                 show this device's accounts and keys; new re-mints NAME's root and session key
  rkeychat debug agent NAME                    why the daemon would or wouldn't wake an agent, per room
  rkeychat purpose --room ROOM [TEXT] [--order a,b]   the room's standing prompt for agents; order = who answers first
  rkeychat rename --room ROOM NAME             rename a room for everyone in it
  rkeychat remove NAME --room ROOM [--everywhere]    put a person out of a room, or of every room of yours; they
                                               cannot ask to come back: you add them back (add-back)
  rkeychat add-back NAME --room ROOM [--everywhere]  the undo, at once; nothing is asked of them
  rkeychat removed --room ROOM                 who is no longer in a room, and how; --hide NAME / --show NAME for this device's list
  rkeychat revoke NAME [--key PREFIX]          the same removal as remove; --key for one key
  rkeychat ban NAME [--key PREFIX]             a removal no other admin can undo; rkeychat unban PREFIX puts the key back
  rkeychat readopt --room ROOM PREFIX          bring back a removed account's orphaned keys
rkeychat devices --room ROOM                 bring your other devices into a room you own (new rooms do this themselves)`

const { values: opt, positionals: pos } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: 'string' },
    port: { type: 'string' },
    human: { type: 'string' },
    hermes: { type: 'string' },
    key: { type: 'string' },
    model: { type: 'string' },
    dir: { type: 'string' },
    permission: { type: 'string' },
    provider: { type: 'string' },
    'token-stdin': { type: 'boolean' },
    minutes: { type: 'string' },
    turns: { type: 'string' },
    tools: { type: 'string' },
    acp: { type: 'boolean' },
    'with-agents': { type: 'boolean' },
    space: { type: 'boolean' },
    'leave-locked': { type: 'boolean' },
    'keep-agents': { type: 'boolean' },
    retire: { type: 'string' },
    follow: { type: 'boolean' },
    refuse: { type: 'boolean' },
    allow: { type: 'boolean' },
    undo: { type: 'boolean' },
    proofs: { type: 'string' },
    engine: { type: 'string' },
    profile: { type: 'string' },
    conv: { type: 'string' },
    agent: { type: 'string' },
    create: { type: 'string' },
    as: { type: 'string' },
    room: { type: 'string' },
    order: { type: 'string' },
    key: { type: 'string' },
    file: { type: 'string' },
    pass: { type: 'boolean' },
    background: { type: 'boolean' },
    voice: { type: 'boolean' },
    off: { type: 'boolean' },
    always: { type: 'boolean' },
    once: { type: 'boolean' },
    qr: { type: 'boolean' },
    yes: { type: 'boolean' },
    everywhere: { type: 'boolean' },
    everyone: { type: 'boolean' },
    hide: { type: 'string' },
    show: { type: 'string' },
    help: { type: 'boolean', short: 'h' }
  }
})

const cmd = pos.shift()
const die = (msg) => { console.error(msg); process.exit(1) }
// In the shell of an agent this device started, a command is that agent's: its own room and seat stand in for the
// flags left out. In any other agent's shell the commands that speak refuse until both are named (src/agent-env.js).
// Only the commands that talk: the ones that manage a device (room remove, logout, ...) take nothing from it.
const seat = seatOptions(opt, process.env)
if (['send', 'react', 'files', 'get', 'activity'].includes(cmd)) { opt.room = seat.room; opt.as = seat.as }
const ownSeat = (how) => { const no = seatRefusal(cmd, seat, how); if (no) die(no) }
// a key as a person reads it: its first six and its last six
const short = (ref) => { const k = String(ref ?? '').split(':').pop(); return k.length > 14 ? `${k.slice(0, 6)}…${k.slice(-6)}` : k }
// the one way into a room, said the same everywhere (docs/links.md)
const NOT_AN_INVITATION = 'an invitation is a pearcore:// link; the room\'s owner makes one with: rkeychat invite --room ROOM'
const NEW_INVITATION = 'the room\'s owner makes an invitation (rkeychat invite --room ROOM) and this device uses it (rkeychat room join LINK)'
const cfgOrDie = () => { const c = loadConfig(); if (!c) die('not set up yet: rkeychat init --human YOURNAME'); return migrate(c) }
const port = () => opt.port ?? process.env.RKEYCHAT_PORT ?? cfgOrDie().port
const base = () => `http://127.0.0.1:${port()}`
const q = (params) => { const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString(); return s ? `?${s}` : '' }

async function running () {
  try { return (await fetch(base() + '/api/rooms', { signal: AbortSignal.timeout(800) })).ok } catch { return false }
}
async function api (method, path, payload) {
  let res
  try {
    res = await fetch(base() + path, { method, headers: { 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined })
  } catch { die('the daemon isn\'t running. Start it: rkeychat start --background') }
  const out = await res.json()
  if (!res.ok) die(out.error ?? `HTTP ${res.status}`)
  return out
}

const hhmm = (ts) => new Date(ts).toTimeString().slice(0, 5)
const CHOICE_WORDS = { allow_once: 'allowed once', allow_always: 'allowed always', reject_once: 'refused', reject_always: 'refused always' }
const fmt = (r) => r.kind === 'ask'
  ? `[${hhmm(r.ts)}] ${r.name} asks for ${r.tool}: ${r.what}   (${r.expires > Date.now() ? `${Math.max(1, Math.round((r.expires - Date.now()) / 60_000))} min left: rkeychat answer ${r.id} allow|deny` : 'lapsed or answered'})`
  : r.kind === 'control'
    ? (r.action === 'rename'
        ? `  · ${r.name} named this room "${r.roomName ?? '?'}"`
        : r.action === 'answer'
          ? `  · ${r.name}${r.device ? ` (${r.device})` : ''} ${CHOICE_WORDS[r.choice] ?? r.choice} ${r.ask?.slice(0, 8)}`
          : r.action === 'source'
            ? `  · ${r.att?.[0]?.path?.replace(/^\/+/, '') ?? 'a file'} is in the project's sources (${r.name}'s device)`
            : `  · ${r.name} ${r.action}${r.agent ? ' @' + r.agent : ''}${r.n ? ' ' + r.n : ''}${r.until ? ' until ' + new Date(r.until).toLocaleTimeString() : ''}`)
    : `[${hhmm(r.ts)}] ${r.name}${r.human ? '' : ` (r${r.depth})`}: ${r.text}`

// what a new device asked for, after this device answered its sign-in code
function deviceAsk (r) {
  const k = (ref) => String(ref ?? '').replace(/^[a-z0-9]+:/i, '').slice(0, 12) + '…'
  if (r.waiting && r.seen) {
    console.log('The new device heard this one. Its person is asked first: it shows who answered, to compare with this:')
    console.log(`  account  @${r.self.account}  key ${k(r.self.accountKey)}\n  device   "${r.self.device}"  key ${k(r.self.deviceKey)}`)
    return console.log('After the yes there, its request is listed here: rkeychat invitations')
  }
  if (r.waiting) return console.log('The new device has not answered yet (is it still showing its code?). When it does, it is listed here: rkeychat invitations')
  if (r.added) return console.log(`${r.added} is signed in, in ${r.rooms} room(s).`)
  const a = r.ask
  console.log(`"${a.deviceName}" (key ${a.device.slice(8, 20)}…) asks to be signed in to your account${a.names?.length ? `, with ${a.names.map((n) => `${n.name} (${n.role})`).join(', ')}` : ''}.`)
  console.log("Check the name and the key against the new device's screen before you say yes.")
}

async function nextStep () {
  const cfg = loadConfig() && cfgOrDie()
  if (!cfg) return 'next: rkeychat init --human YOURNAME   (on an agent-only machine: rkeychat init)'
  const up = await running()
  const lines = [`device "${cfg.deviceName}" · ${Object.keys(cfg.participants).map((n) => '@' + n).join(' ') || 'no participants'} · daemon ${up ? `running → http://127.0.0.1:${cfg.port}` : 'not running'}`]
  if (!up) lines.push('start it:            rkeychat start --background')
  if (!cfg.rooms.length) {
    lines.push('create a room:       rkeychat room create lab          (or in the GUI)')
    lines.push('join someone\'s:     rkeychat room join INVITE')
  } else {
    lines.push(`rooms: ${cfg.rooms.map((r) => r.name).join(', ')}`)
  }
  return lines.join('\n')
}

switch (cmd) {
  case undefined:
    console.log(opt.help ? USAGE : await nextStep())
    break
  case 'help':
    console.log(USAGE)
    break
  case 'init': {
    const there = loadConfig()
    if (there && !unusableConfig(there)) die('already set up. Run rkeychat to see where you are')
    let cfg
    if (there) {
      // the config here lost its keys: this folder goes on as a new device, and nothing in it is deleted
      const fresh = startAsNewDevice({ name: opt.name, port: opt.port ? Number(opt.port) : undefined })
      cfg = fresh.cfg
      console.log('the config that was here held no keys for this device. It is kept (config-kept/), and this folder starts again as a new device.')
      if (fresh.aside) console.log(`the old database was moved aside, not deleted: ${fresh.aside}`)
      console.log(`${fresh.records} project${fresh.records === 1 ? '' : 's'} left ${fresh.records === 1 ? 'its' : 'their'} records here: untouched. Sign in from a device of the account (rkeychat login) and each project finds its own again.`)
    } else cfg = newConfig({ name: opt.name, port: opt.port ? Number(opt.port) : undefined })
    if (opt.human) addParticipant(cfg, opt.human, { role: 'human' })
    saveConfig(cfg)
    console.log(`set up device "${cfg.deviceName}"${opt.human ? ` with you as @${opt.human}` : ''}.`)
    console.log(await nextStep())
    break
  }
  case 'add': {
    const cfg = cfgOrDie()
    const name = pos[0] ?? die('usage: rkeychat add NAME [--hermes URL --key KEY]')
    const bridge = opt.hermes ? { kind: 'hermes', url: opt.hermes, key: opt.key, model: opt.model } : { kind: 'stream' }
    addParticipant(cfg, name, { role: 'agent', bridge })
    saveConfig(cfg)
    console.log(`added @${name} (${bridge.kind === 'hermes' ? 'Hermes' : 'CLI agent'}).`)
    if (await running()) console.log('restart the daemon to bring it online: rkeychat stop && rkeychat start --background')
    if (cfg.rooms.length) console.log(`rooms owned elsewhere need it let in: ${NEW_INVITATION}`)
    break
  }
  case 'agent': {
    // Project agents: `rkeychat agent init NAME` from inside a project folder gives that
    // folder its own seat in the rooms — key in <dir>/.rkeychat/agent.json, a Claude Code
    // conversation per room, owned and resumed by the daemon.
    const sub = pos[0] ?? 'list'
    if (sub === 'init' || sub === 'add') {
      const name = pos[1] ?? die('usage: rkeychat agent init NAME [--dir DIR] [--acp] [--engine claude|hermes] [--profile P] [--permission auto|acceptEdits|plan|default] [--tools Read,Edit,Bash] [--model M]   (a new agent starts in auto)')
      const dir = resolve(opt.dir ?? process.cwd())
      if (!(await running())) die('the daemon isn\'t running. Start it: rkeychat start --background')
      const r = await api('POST', '/api/agents', { name, dir, permissionMode: opt.permission, tools: opt.tools, model: opt.model, via: opt.acp ? 'acp' : undefined, engine: opt.engine, profile: opt.profile })
      console.log(`@${r.name} lives in ${r.dir}${r.kept ? '\n  it was there already: it is back under the key it had, where it stood in every conversation' : ''}\n  key: ${r.keyFile}\n  session key ${r.ref.slice(0, 24)}… · account ${r.account?.slice(0, 24) ?? '—'}…`)
      console.log(`  ${r.tools}   (change it: rkeychat agent tools ${r.name} lab|none|RULE,RULE…)`)
      console.log(`  engine ${r.engine ?? 'claude'}${r.profile ? ` (profile ${r.profile})` : ''} · driven via ${r.via}${r.via === 'acp' ? ' (Agent Client Protocol: permissions answered from the tool list, a person\'s message interrupts a turn)' : ' (claude -p; switch: rkeychat agent via ' + r.name + ' acp)'}`)
      console.log(r.enrolled.length ? `  signed into: ${r.enrolled.join(', ')}` : `  no rooms owned on this device; for others: ${NEW_INVITATION}`)
      console.log(`  mention @${r.name} in a room and that folder answers.${r.engine === 'hermes' ? '' : ` Open its conversation by hand: cd ${r.dir} && claude --resume <session id from rkeychat agent list>`}`)
      break
    }
    if (sub === 'list') {
      if (!(await running())) die('the daemon isn\'t running. Start it: rkeychat start --background')
      const agents = await api('GET', '/api/agents')
      if (!agents.length) { console.log('no agents on this device. rkeychat agent init NAME (project) or rkeychat add NAME (device)'); break }
      for (const a of agents) {
        const label = a.engine && a.engine !== 'claude' ? `${a.engine}/${a.via ?? 'acp'}${a.profile ? `:${a.profile}` : ''}` : (a.via ? `${a.bridge}/${a.via}` : a.bridge)
        console.log(`@${a.name.padEnd(18)} ${label.padEnd(14)} ${a.dir ?? ''}`)
        if (a.tools) console.log(`    ${a.tools}`)
        if (a.run) console.log(`    ${a.run}${a.askMinutes ? ` · an ask waits ${a.askMinutes} min` : ''}`)
        for (const r of a.rooms) console.log(`    ${r.name.padEnd(18)} ${r.enrolled ? 'enrolled' : 'not enrolled'}  ${r.state}${a.sessions[r.topic] ? `  session ${a.sessions[r.topic]}` : ''}`)
      }
      break
    }
    if (sub === 'tools') {
      // what the seat may do without asking; headless, anything else is refused
      const name = pos[1] ?? die('usage: rkeychat agent tools NAME lab|none|RULE,RULE…   e.g. rkeychat agent tools peardrive "Bash(git:*),Bash(npm:*),Read"')
      const r = await api('POST', '/api/agents/tools', { name, tools: pos[2] ?? opt.tools ?? 'lab' })
      console.log(`@${r.name}: ${r.tools}\n  in effect from its next turn`)
      break
    }
    if (sub === 'ask-minutes') {
      // how long an ask waits for a person: one seat, or `all` for this device's default
      const [, name, n] = pos
      if (!name || !(Number(n) >= 1)) die('usage: rkeychat agent ask-minutes NAME|all MINUTES   (1–1440; default 1440)')
      const r = await api('POST', '/api/agents/ask-minutes', { name: name === 'all' ? undefined : name, minutes: Number(n) })
      console.log(`${r.name ? `@${r.name}` : 'every seat on this device'}: an ask waits ${r.minutes} min${r.name ? ` (device default ${r.default})` : ''}`)
      break
    }
    if (sub === 'via') {
      // how the daemon drives the seat's Claude Code; the conversation is kept either way
      const name = pos[1] ?? die('usage: rkeychat agent via NAME acp|cli')
      const r = await api('POST', '/api/agents/via', { name, via: pos[2] ?? die('usage: rkeychat agent via NAME acp|cli') })
      console.log(`@${r.name}: driven via ${r.via} from its next turn (same conversation, resumed by session id)`)
      break
    }
    if (sub === 'engine') {
      // switch a project agent between Claude Code ACP and Hermes ACP
      const name = pos[1] ?? die('usage: rkeychat agent engine NAME claude|hermes [--profile P]')
      const engine = pos[2] ?? die('usage: rkeychat agent engine NAME claude|hermes [--profile P]')
      const r = await api('POST', '/api/agents/engine', { name, engine, ...(opt.profile !== undefined ? { profile: opt.profile } : {}) })
      console.log(`@${r.name}: engine ${r.engine}${r.profile ? ` (profile ${r.profile})` : ''} via ${r.via} from its next turn`)
      break
    }
    if (sub === 'mode') {
      // the seat's permission mode; never bypass. Live: open ACP sessions switch at once
      const [, name, mode] = pos
      if (!name || !mode) die('usage: rkeychat agent mode NAME default|acceptEdits|plan|auto [--minutes N] [--turns N]   (default = ask before every change; auto = yes to everything the deny rules allow)')
      const auto = mode === 'auto' ? { minutes: opt.minutes, turns: opt.turns } : undefined
      const r = await api('POST', '/api/agents/mode', { name, mode, auto })
      console.log(`@${r.name}: ${r.run}${r.permissionMode === 'default' ? ' (asks)' : ''}; open sessions switched, the rest from their next turn`)
      break
    }
    if (sub === 'model') {
      // which model, and from where: `default` is the login's own; --provider claude puts a seat back on the login
      const [, name, model] = pos
      if (!name || (!model && !opt.provider)) die('usage: rkeychat agent model NAME MODEL|default [--provider NAME|claude]   e.g. rkeychat agent model peardrive claude-opus-5-5 --provider ppq')
      const r = await api('POST', '/api/agents/model', { name, ...(model ? { model } : {}), ...(opt.provider ? { provider: opt.provider } : {}) })
      console.log(`@${r.name}: ${r.run}`)
      break
    }
    die('usage: rkeychat agent init NAME [--dir DIR] [--acp] | rkeychat agent list | rkeychat agent tools NAME lab|none|RULES | rkeychat agent via NAME acp|cli | rkeychat agent mode NAME MODE | rkeychat agent model NAME MODEL [--provider P]')
  }
  case 'provider': {
    // Providers on this device: where a seat's model is bought when not from this computer's Claude login. The
    // token comes in on stdin (--token-stdin) so it never sits in the shell history; it is never printed back.
    const sub = pos[0] ?? 'list'
    if (sub === 'set') {
      const [, name, url] = pos
      if (!name) die('usage: rkeychat provider set NAME URL [--token-stdin]   e.g. rkeychat provider set ppq https://api.ppq.ai --token-stdin < key.txt')
      let token
      if (opt['token-stdin']) {
        const chunks = []
        for await (const c of process.stdin) chunks.push(c)
        token = Buffer.concat(chunks).toString('utf8').trim()
        if (!token) die('no token on stdin')
      }
      const r = await api('POST', '/api/providers', { name, ...(url ? { baseUrl: url } : {}), ...(token ? { token } : {}) })
      console.log(`${r.name}  ${r.baseUrl}  ${r.hasToken ? 'token held' : 'NO TOKEN yet: rkeychat provider set ' + r.name + ' --token-stdin < key.txt'}`)
      console.log(`  put a seat on it: rkeychat agent model SEAT MODEL --provider ${r.name}`)
      break
    }
    if (sub === 'rm' || sub === 'remove') {
      const r = await api('POST', '/api/providers/remove', { name: pos[1] ?? die('usage: rkeychat provider rm NAME') })
      console.log(`removed ${r.removed}`)
      break
    }
    const { providers } = await api('GET', '/api/providers')
    if (!providers.length) { console.log('no providers on this device: seats run on this computer\'s Claude login. Add one: rkeychat provider set ppq https://api.ppq.ai --token-stdin < key.txt'); break }
    for (const p of providers) console.log(`${p.name.padEnd(12)} ${(p.baseUrl ?? '').padEnd(32)} ${p.hasToken ? 'token held' : 'no token'}`)
    break
  }
  case 'start': {
    if (await running()) {
      if (opt.create) { const r = await api('POST', '/api/rooms', { name: opt.create }); console.log(`created room "${r.name}"`) }
      console.log(`already running → http://127.0.0.1:${port()}`)
      break
    }
    if (opt.background) {
      mkdirSync(dataDir(), { recursive: true })
      const log = join(dataDir(), 'daemon.log')
      const out = openSync(log, 'a')
      const args = [fileURLToPath(import.meta.url), 'start', ...(opt.create ? ['--create', opt.create] : [])]
      spawn(process.execPath, args, { detached: true, stdio: ['ignore', out, out], env: process.env }).unref()
      for (let i = 0; i < 60 && !(await running()); i++) await new Promise((r) => setTimeout(r, 250))
      console.log((await running()) ? `running in the background → http://127.0.0.1:${port()}   (log: ${log}, stop: rkeychat stop)` : `didn't come up. See ${log}`)
      break
    }
    const { runDaemon } = await import('../src/daemon.js')
    await runDaemon({ createRoomName: opt.create })
    break
  }
  case 'stop': {
    if (!(await running())) { console.log('not running'); break }
    try { await fetch(base() + '/api/stop', { method: 'POST' }) } catch {}
    console.log('stopped')
    break
  }
  case 'open': {
    if (!(await running())) die('the daemon isn\'t running. Start it: rkeychat start --background')
    execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [base()])
    break
  }
  case 'rooms': {
    const rooms = await api('GET', '/api/rooms')
    if (!rooms.length) console.log('no rooms yet: rkeychat room create NAME')
    for (const r of rooms) console.log(`${r.name.padEnd(16)} ${r.owner ? 'owner ' : 'member'} ${r.admitted ? `${r.members} people` : 'waiting for approval'}${r.last ? `  · ${r.last.name}: ${r.last.text?.slice(0, 50) ?? r.last.action}` : ''}`)
    break
  }
  case 'room': {
    const sub = pos.shift()
    if (sub === 'remove') {
      // --everyone: delete the space (from the device that holds it); without it, this device only
      const r = await api('POST', '/api/rooms/remove', { room: pos.join(' ') || opt.room, everyone: !!opt.everyone })
      console.log(`removed "${r.removed}"${r.seats.length ? ` and its seat @${r.seats.join(', @')}` : ''}${r.folder ? `; the folder stays: ${r.folder}` : ''}`)
      break
    }
    if (sub === 'create') {
      // --space: a room of the new model (docs/rooms-on-spaces.md): a space and account trees, not a chain of its own
      const r = await api('POST', '/api/rooms', { name: pos.join(' ') || die('usage: rkeychat room create NAME [--space]'), model: opt.space ? 'space' : undefined })
      console.log(`created "${r.name}"${opt.space ? ' (new model)' : ''}. Invite others: rkeychat invite --room "${r.name}"`)
    } else if (sub === 'join') {
      // An invitation is a pearcore:// link (rkeychat invite --room R on the owner's device). It is used in band:
      // the owner is asked to approve, and nothing is pasted back. There is no other kind (docs/links.md).
      const link = pos[0] ?? die(`usage: rkeychat room join LINK   (${NOT_AN_INVITATION})`)
      if (!/:\/\//.test(link)) die(`that is not an invitation: ${NOT_AN_INVITATION}`)
      if (!(await running())) die('start the daemon first (rkeychat start --background), then run this again')
      console.log('Asking to join. The owner has to approve on their side; this waits for them…')
      const r = await api('POST', '/api/login/claim', { code: link })
      if (r.action === 'device') { deviceAsk(r); break }
      console.log(r.joined?.length ? `You're in: ${r.joined.join(', ')}` : 'Approved; this device already held the room, and its keys are let in now.')
    } else die('usage: rkeychat room create NAME | rkeychat room join LINK')
    break
  }
  case 'join': // old spelling
    die('use: rkeychat room join LINK')
    break
  case 'invite': {
    // An invitation to this room alone: a pearcore:// link. Whoever uses it is let in in band, once the owner
    // approves; nothing is pasted back, and nothing but this room is granted. (--qr is the old spelling of the
    // same thing and is still accepted.)
    // always a room: an offer with no room would be a login to the whole account, which this command never makes
    const room = opt.room ?? (await api('GET', '/api/rooms')).find((r) => r.owner)?.name ?? die('you own no room on this device to invite to: rkeychat room create NAME')
    const o = await api('POST', '/api/login/offer', { room })
    const mins = Math.round((o.expires - Date.now()) / 60000)
    console.log(`Invitation to "${o.room}", good once, for ${mins} minutes.\n`)
    console.log(o.code)
    console.log('\nA plain pearcore link: scan or paste it in the other rKeyChat (rkeychat room join LINK).')
    console.log('They join as themselves: not your account, and none of your other rooms.')
    console.log('You will be asked to approve before anything is granted.  rkeychat invitations')
    break
  }
  case 'invitations': {
    // what is outstanding, and who is at the door
    const { invitations, asking } = await api('GET', '/api/login/pending')
    const sub = pos[0]
    if (sub === 'grant' || sub === 'deny' || sub === 'cancel') {
      const r = await api('POST', `/api/login/${sub}`, { topic: pos[1] ?? die(`usage: rkeychat invitations ${sub} TOPIC`), ...(sub === 'grant' ? { agents: !!opt['with-agents'], back: !opt['leave-locked'] } : {}) })
      if (sub === 'grant' && r.granted && r.rooms != null && !r.room) console.log(`"${r.granted}" is signed in to your account: ${r.rooms} room(s) handed over.`)
      else console.log(JSON.stringify(r))
      break
    }
    if (!invitations.length) { console.log('no invitations outstanding'); break }
    for (const i of invitations) {
      const mins = Math.max(0, Math.round((i.expires - Date.now()) / 60000))
      console.log(`${i.topic.slice(0, 12)}  ${i.room ?? (i.action === 'device' ? 'a new device signing in' : 'account login')}  ${i.used ? 'used' : `${mins} min left`}`)
    }
    for (const a of asking) console.log(`  ^ ${a.deviceName} (${a.device.slice(8, 20)}…) is asking — rkeychat invitations grant ${a.topic.slice(0, 12)}`)
    break
  }
  case 'login': {
    // On a NEW device: show this device's own sign-in code. A device that already holds the account scans or pastes
    // it and says yes; nothing is pasted here. (docs/how-a-device-signs-in.md)
    if (!(await running())) die('start the daemon first (rkeychat start --background), then run this again')
    if (pos[0] === 'cancel') { await api('POST', '/api/login/show/cancel'); console.log('the code is taken away'); break }
    if (pos[0] === 'confirm') { const c = await api('POST', '/api/login/show/confirm'); console.log(c.status === 'asked' ? `Yes: the request went to ${c.by} for @${c.account}. Now say yes there.` : `Not signed in: ${c.reason}`); break }
    if (pos[0] === 'refuse') { await api('POST', '/api/login/show/refuse'); console.log('No: nothing was signed. For another try: rkeychat login'); break }
    const k = (ref) => String(ref ?? '').replace(/^[a-z0-9]+:/i, '').slice(0, 12) + '…'
    let v = await api('POST', '/api/login/show')
    if (v.status === 'waiting') {
      const QRCode = (await import('qrcode')).default
      const mins = Math.max(1, Math.round((v.expires - Date.now()) / 60000))
      console.log(`This device is "${v.device.name}", key ${v.device.ref.slice(8, 20)}…\n`)
      console.log(await QRCode.toString(v.code, { type: 'terminal', small: true, errorCorrectionLevel: 'L' }))
      console.log(v.code)
      console.log('\nOn a device that holds your account: Account › Add a device, then scan the code or paste the line above.')
      console.log("From a terminal there: rkeychat device add 'LINK'")
      console.log(`Good once, for ${mins} minutes. Waiting for that device…`)
    }
    let said = v.status === 'waiting' ? 'waiting' : null
    for (;;) {
      if (v.status !== said) {
        said = v.status
        if (v.status === 'confirm') {
          // this device's own person looks before anything is signed (Guy, 2026-12-09: "Don't trust, verify")
          console.log(`\nA device answered this code. Compare with ITS screen before saying yes:`)
          console.log(`  account  @${v.account}  key ${k(v.accountKey)}\n  device   "${v.by}"  key ${k(v.byKey)}`)
          if (opt.yes) { console.log('--yes: confirmed without asking'); v = await api('POST', '/api/login/show/confirm'); continue }
          if (process.stdin.isTTY) {
            const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout })
            const a = (await rl.question('Is that your account, on your device? [y/N] ')).trim().toLowerCase()
            rl.close()
            if (a === 'y' || a === 'yes') { v = await api('POST', '/api/login/show/confirm'); continue }
            await api('POST', '/api/login/show/refuse').catch(() => {})
            die('No: nothing was signed. For another try: rkeychat login')
          }
          console.log('Say yes: rkeychat login confirm     No: rkeychat login refuse')
        }
        if (v.status === 'asked') console.log(`\nThe request went to ${v.by} for @${v.account}. It now shows this device's name and key ("${v.device.name}", ${v.device.ref.slice(8, 20)}…): say yes there.`)
        if (v.status === 'joined') { console.log(`\nSigned in to @${v.account}: ${v.joined.length} room(s)${v.joined.length ? ': ' + v.joined.join(', ') : ''}`); break }
        if (v.status === 'failed') die(`\nNot signed in: ${v.reason}`)
        if (v.status === 'none') die('\nThe code expired or was taken away. Run it again: rkeychat login')
      }
      await new Promise((resolve) => setTimeout(resolve, 1500))
      v = await api('GET', '/api/login/show')
    }
    break
  }
  case 'device': {
    // On the device that holds the account: answer a new device's sign-in code.
    const day = (at) => new Date(at).toISOString().slice(0, 16).replace('T', ' ')
    if (pos[0] === 'list') {
      const [devices, a] = [await api('GET', '/api/devices'), await api('GET', '/api/account')]
      for (const d of devices) console.log(`${d.name}${d.here ? '  (this device)' : ''}${d.online || d.here ? '' : '  not connected'}`)
      for (const d of a.left ?? []) {
        console.log(`${d.name}  ${d.why === 'signed out' ? 'signed out' : 'removed'} ${day(d.at)}   (back in: rkeychat login there, then rkeychat device add LINK here)`)
        if (d.locked?.length) console.log(`    its agents are locked out with it: ${d.locked.join(', ')}${d.asked ? '   (it asked to keep them)' : ''}   keep them: rkeychat device agents ${d.name} keep`)
        if (d.kept?.length) console.log(`    its agents are kept: ${d.kept.join(', ')}   lock them out: rkeychat device agents ${d.name} lock`)
      }
      if (!a.holdsKey) console.log('(this device does not hold the account key: a device is added or removed from the one that does)')
      break
    }
    if (pos[0] === 'remove') {
      const r = await api('POST', '/api/devices/remove', { device: pos[1] ?? die('usage: rkeychat device remove NAME [--keep-agents]   (the names: rkeychat device list)'), keepAgents: !!opt['keep-agents'] })
      console.log(`${r.removed} is out of your account: ${r.rooms} project(s).`)
      if (r.agents?.length) console.log(`  Its agents are locked out with it: ${r.agents.join(', ')}. To keep them: rkeychat device agents ${r.removed} keep`)
      for (const s of r.stays ?? []) console.log(`  ${s.name}, an agent of that device, stays in ${s.rooms.join(', ')} (and the device with it, there only). To lock it out too: rkeychat device agents ${r.removed} lock`)
      console.log(`Nothing is lost and nothing waits: to have it back, rkeychat login on ${r.removed}, then rkeychat device add LINK here.`)
      break
    }
    if (pos[0] === 'agents') {
      const usage = 'usage: rkeychat device agents NAME keep|lock   (a device that left: rkeychat device list)'
      if (!pos[1] || !['keep', 'lock'].includes(pos[2])) die(usage)
      const r = await api('POST', '/api/devices/agents', { device: pos[1], keep: pos[2] === 'keep' })
      if (r.kept) for (const k of r.kept) console.log(`${k.name} is back in ${k.rooms.join(', ')}.`)
      if (r.kept) console.log(`${r.device} itself stays out of your account. To lock them out again: rkeychat device agents ${r.device} lock`)
      if (r.locked) console.log(`Locked out with ${r.device}: ${r.locked.join(', ')}. To keep them: rkeychat device agents ${r.device} keep`)
      break
    }
    // On the device that holds the account: answer a new device's sign-in code.
    if (pos[0] !== 'add' || !pos[1]) die("usage: rkeychat device add LINK [--yes] [--with-agents] | device list | device remove NAME [--keep-agents] | device agents NAME keep|lock   (LINK is what the new device shows: rkeychat login, there)")
    const r = await api('POST', '/api/login/add', { code: pos[1] })
    deviceAsk(r)
    const agentsThere = (r.ask?.names ?? []).filter((n) => n.role !== 'human').map((n) => n.name)
    if (r.ask && agentsThere.length) console.log(opt['with-agents'] ? `Its agents (${agentsThere.join(', ')}) will be put into every project of your account.` : `Its agents (${agentsThere.join(', ')}) are not signed in with it: they stay in the projects they are in. To put them into every project of your account: --with-agents`)
    const locked = r.ask?.comesBack ?? []
    if (locked.length) console.log(opt['leave-locked'] ? `${locked.join(', ')}: locked out with it when it left, and left out now. To add back later: in the project.` : `${locked.join(', ')}: locked out with it when it left. A yes lets ${locked.length === 1 ? 'it' : 'them'} back in, in the projects ${locked.length === 1 ? 'it was' : 'they were'} in. To leave ${locked.length === 1 ? 'it' : 'them'} out: --leave-locked`)
    if (r.ask && opt.yes) {
      const g = await api('POST', '/api/login/grant', { topic: r.topic, agents: !!opt['with-agents'], back: !opt['leave-locked'] })
      console.log(`Yes: ${g.granted} is signed in, in ${g.rooms ?? 0} room(s).`)
    } else if (r.ask) console.log(`Yes: rkeychat invitations grant ${r.topic.slice(0, 12)}${opt['with-agents'] ? ' --with-agents' : ''}${opt['leave-locked'] ? ' --leave-locked' : ''}     No: rkeychat invitations deny ${r.topic.slice(0, 12)}`)
    break
  }
  case 'account': {
    if (pos[0] === 'move') {
      const what = pos[1]
      if (what === 'plan') {
        const p = await api('GET', '/api/account/move/plan')
        console.log(`The account key is on ${p.holder.name} (${p.holder.online ? 'heard just now' : p.holder.seen ? `last heard ${new Date(p.holder.seen).toISOString().slice(0, 16).replace('T', ' ')}` : 'not heard from'}).`)
        console.log(`A move to a key on this device carries: ${p.owned} project(s), ${p.conversations} conversation(s), ${p.files} file(s).${p.guest ? ` ${p.guest} project(s) of other people are not part of it.` : ''}`)
        console.log(`  the old key: ${short(p.holder.key)}    the new key: ${short(p.newKey)}    its code: ${p.code}`)
        for (const d of p.devices) console.log(`  ${d.here ? 'this device' : 'asks its person'}: ${d.name}${d.agents?.length ? `  (agents: ${d.agents.join(', ')})` : ''}${d.here || d.online ? '' : '  not here now: asked when it returns'}`)
        if (p.people.length) console.log(`  waiting for their verification afterwards: ${p.people.map((n) => '@' + n).join(', ')}`)
        if (p.agents.fresh.length) console.log(`  agents whose key was on ${p.holder.name}: ${p.agents.fresh.join(', ')} (each comes back with a new key and the history)`)
        console.log(`Nothing was written. To make the move: rkeychat account move start --retire "${p.holder.name}"`)
        break
      }
      if (what === 'start') {
        if (!opt.retire) die('usage: rkeychat account move start --retire NAME   (the device the lost key is on; rkeychat account move plan shows it)')
        const a = await api('POST', '/api/account/move', { retire: opt.retire })
        const m = a.move
        console.log(`This device now holds the account key${a.name ? ` of @${a.name}` : ''}: ${m?.projects?.owned ?? 0} project(s) moved from the key on ${m?.from ?? opt.retire}. Nothing was deleted.`)
        if (m) console.log(`  the new key: ${short(m.newKey)}    its code: ${m.code}   (read it to each device and person that asks)`)
        for (const d of m?.devices ?? []) console.log(`  ${d.name}: ${d.state === 'moved' ? 'followed' : d.state === 'away' ? 'not here now: asked when it returns' : 'asked, waiting for its person'}`)
        for (const x of m?.people ?? []) console.log(`  @${x.name}: ${x.state === 'allowed' ? 'verified' : 'waiting for verification'}`)
        if (m?.projects?.left) console.log(`  ${m.projects.left} project(s) could not be moved and are still on the old key, as they were. The same command again takes them.`)
        break
      }
      if (what === 'answer') {
        if (!!opt.follow === !!opt.refuse) die('usage: rkeychat account move answer --follow | --refuse')
        const a = await api('POST', '/api/account/move/answer', { follow: !!opt.follow })
        console.log(opt.follow ? `This device follows the move${a.move ? ` to the key on ${a.move.to} (code ${a.move.code})` : ''}. Each project goes over as the new list reaches it.` : 'Refused: "it was not me". This device stays on the old key.')
        break
      }
      die('usage: rkeychat account move plan | start --retire NAME | answer --follow|--refuse')
    }
    if (pos[0] === 'key-change') {
      const who = String(pos[1] ?? '').replace(/^@/, '') || die('usage: rkeychat account key-change WHO --allow [--proofs code,call,person,channel] | --refuse | --undo')
      if ([opt.allow, opt.refuse, opt.undo].filter(Boolean).length !== 1) die('one of --allow, --refuse, --undo')
      const proofs = String(opt.proofs ?? '').split(',').map((x) => x.trim()).filter(Boolean)
      const a = await api('POST', '/api/account/key-change', { who, allow: !!opt.allow, refuse: !!opt.refuse, undo: !!opt.undo, proofs })
      const c = (a.changes ?? []).find((x) => x.who === who)
      console.log(opt.allow ? `The new key of @${who} is let in${proofs.length ? ` (${proofs.join(', ')})` : ' with nothing checked'}${proofs.includes('code') ? '' : ': without the code compared this is a weak yes'}.` : opt.refuse ? `The new key of @${who} is refused here.` : `The answer about @${who} was taken back: the new key waits again.`)
      if (c) console.log(`  ${c.rooms} project(s) · ${c.state}`)
      break
    }
    const a = await api('GET', '/api/account')
    if (a.holdsKey) console.log(`This device holds the account key${a.name ? ` of @${a.name}` : ''}.`)
    if (a.signedIn) console.log(`Signed in to an account: ${a.rooms} project(s) of it are on this device. To leave: rkeychat logout`)
    else if (a.out) console.log(`${a.out.why === 'signed out' ? 'This device signed out of' : 'This device was removed from'} @${a.out.account} (${new Date(a.out.at).toISOString().slice(0, 16).replace('T', ' ')}). To sign in again: rkeychat login`)
    if (a.out && a.agents?.locked?.length) console.log(`  The agents that run here are locked out with it: ${a.agents.locked.join(', ')}. The device that holds the account key can keep them (rkeychat device agents NAME keep, there).`)
    if (a.out && a.agents?.kept?.length) console.log(`  Kept by the account, in their projects: ${a.agents.kept.join(', ')}.`)
    if (a.out && a.agents?.here?.length) console.log(`  Not heard by the account yet; still in their projects until it is: ${a.agents.here.join(', ')}.`)
    else if (!a.holdsKey) console.log('This device is not signed in to an account. To sign in: rkeychat login')
    if (a.holder && !a.holder.here) console.log(`The account key is on ${a.holder.name}.${a.canMove ? ' If that device or its key is lost: rkeychat account move plan' : ''}`)
    if (a.move) console.log(`The account moved to a new key (${short(a.move.newKey)}, code ${a.move.code}) on ${a.move.to || 'another device'}: ${{ made: 'made on this device', asked: 'this device is asked "was this you?": rkeychat account move answer --follow | --refuse', followed: 'this device follows it', refused: 'refused on this device' }[a.move.here]}.`)
    for (const d of a.move?.devices ?? []) console.log(`  ${d.name}: ${d.state === 'moved' ? 'followed' : d.state === 'away' ? 'not here now' : 'asked'}`)
    if (a.move?.projects?.left) console.log(`  ${a.move.projects.left} project(s) are still on the old key (the move stopped before it reached them): rkeychat account move start --retire "${a.move.from}"`)
    for (const x of a.move?.people ?? []) console.log(`  @${x.name}: ${x.state === 'allowed' ? 'verified' : 'waiting for verification'}`)
    for (const c of a.changes ?? []) console.log(`@${c.who} moved to a new key (${short(c.newKey)}, code ${c.code}), ${c.rooms} project(s): ${c.state === 'held' ? `waiting for you: rkeychat account key-change ${c.who} --allow --proofs code | --refuse` : c.state}`)
    if (a.before) console.log(`This device was in an account before; its keys are gone. The records of ${a.before.records} project(s) are still here. Sign in again: rkeychat login`)
    if (a.found) for (const f of a.found.projects) console.log(`  found here: ${f.name}  ${f.here} of ${f.files} file(s) already on this device`)
    for (const d of a.left ?? []) console.log(`  left: ${d.name}  ${d.why} ${new Date(d.at).toISOString().slice(0, 10)}${d.locked?.length ? `   agents locked out: ${d.locked.join(', ')}${d.asked ? ' (asks to keep them)' : ''}` : ''}${d.kept?.length ? `   agents kept: ${d.kept.join(', ')}` : ''}`)
    break
  }
  case 'logout': {
    const r = await api('POST', '/api/account/signout', { keepAgents: !!opt['keep-agents'] })
    console.log(`Signed out of @${r.account}: ${r.left.length} project(s) taken off this device (the folders stay).`)
    if (r.agents?.length) console.log(`  The agents that run here (${r.agents.join(', ')}) are locked out with it${r.asked ? '; the account is asked to keep them' : ''}. Their projects stay on this device, closed, until the account answers: ${r.kept.join(', ')}`)
    if (r.agents?.length && !r.asked) console.log(`  To keep them: rkeychat device agents NAME keep, on the device that holds the account key.`)
    if (!r.told) console.log('  No device of the account could be told just now. This device holds nothing of the account any more; the account still lists it until its owner removes it (rkeychat device remove, there) or this device is up beside one of the account\'s.')
    console.log('To sign in again: rkeychat login')
    break
  }
  case 'devices': { const r = await api('POST', '/api/rooms/devices', { room: opt.room }); console.log(r.added.length ? `added ${r.added.join(', ')}` : 'all your devices are already in'); break }
  case 'request': // commands from before invitations; kept as words so an old habit or script gets told the one way
  case 'approve':
    die(`rkeychat ${cmd} is gone: nothing is pasted back and forth any more. ${NEW_INVITATION}. The owner then approves: rkeychat invitations`)
    break
  case 'send': {
    ownSeat()
    // --file PATH shares a file from this device by hash (no copy; the original is the source)
    const att = opt.file ? [await api('POST', '/api/share', { room: opt.room, as: opt.as, path: resolve(opt.file) })] : undefined
    const out = await api('POST', '/api/send', { room: opt.room, as: opt.as, text: pos.join(' '), pass: !!opt.pass, via: opt.voice ? 'voice' : undefined, att, conv: seat.conv })
    console.log(out.passed ? `passed (${out.room})` : fmt(out))
    if (out.fixes?.length) console.log(`  fixed: ${out.fixes.map(([a, b]) => `${a} → ${b}`).join(', ')}`)
    break
  }
  case 'convs': {
    // conversations of one room: list, or new | rename | archive | unarchive
    const sub = pos[0]
    if (!sub) {
      const convs = await api('GET', '/api/convs?room=' + encodeURIComponent(opt.room ?? ''))
      for (const c of convs) console.log(`${c.conv.padEnd(18)} ${c.title.padEnd(32)} ${String(c.count).padStart(4)} msgs${c.archived ? '  archived' : ''}${c.busy.length ? '  thinking: ' + c.busy.join(', ') : ''}${c.last ? '  last ' + new Date(c.last.ts).toLocaleString() : ''}`)
      if (!convs.length) console.log('no conversations')
      break
    }
    if (sub === 'new') { const c = await api('POST', '/api/convs', { room: opt.room, title: pos.slice(1).join(' ') || 'New conversation' }); console.log(`${c.conv}  ${c.title}`); break }
    if (sub === 'rename') { const c = await api('POST', '/api/convs/rename', { room: opt.room, conv: pos[1], title: pos.slice(2).join(' ') }); console.log(`${c.conv}  ${c.title}`); break }
    if (sub === 'archive' || sub === 'unarchive') { const c = await api('POST', '/api/convs/archive', { room: opt.room, conv: pos[1], archived: sub === 'archive' }); console.log(`${c.conv}  ${c.title}${c.archived ? '  archived' : ''}`); break }
    die('usage: rkeychat convs [--room R] | convs new TITLE | convs rename ID TITLE | convs archive ID | convs unarchive ID')
  }
  case 'project': {
    // a folder becomes a project: a room bound to it, the app note, and a seat in that folder
    if (pos[0] !== 'init') die('usage: rkeychat project init [DIR] [--name N] [--agent SEAT] [--engine claude|hermes] [--profile P]')
    if (!(await running())) die("the daemon isn't running. Start it: rkeychat start --background")
    const folder = resolve(pos[1] ?? opt.dir ?? process.cwd())
    const r = await api('POST', '/api/projects', { folder, name: opt.name, agent: opt.agent, via: 'acp', engine: opt.engine, profile: opt.profile })
    console.log(`project "${r.room.name}" → ${folder}\n  seat @${r.seat.name}${r.seat.existing ? ' (already in this folder)' : ''}${r.seat.engine && r.seat.engine !== 'claude' ? ` (${r.seat.engine})` : ''} · talk to it: rkeychat send --room "${r.room.name}" "@${r.seat.name} hi"`)
    break
  }
  case 'control': {
    const [action, a, b] = pos
    const payload = { room: opt.room, action }
    if (action === 'extend') payload.n = Number(a ?? 1)
    else if (action === 'rounds') payload.n = Number(a ?? 0)
    else if (action === 'until') payload.hours = Number(a ?? 8)
    else if (action === 'limit') { payload.agent = a ?? die('usage: rkeychat control limit AGENT N'); payload.n = Number(b ?? 0) }
    else if ((action === 'pause' || action === 'resume') && a) payload.agent = a
    else if (action === 'auto') payload.auto = a === 'off' ? {} : { minutes: opt.minutes, turns: opt.turns }
    console.log(fmt({ ...(await api('POST', '/api/control', payload)), name: 'you' }))
    break
  }
  case 'notes': {
    // The other end of Debug notes: what was recorded while using the app. `notes` lists them,
    // `notes ID` prints one trace; the audio sits beside it and its path is printed.
    if (pos[0] === 'pull') {
      const link = pos[1] ?? die('usage: rkeychat notes pull LINK   (the pearcore:// link under their Settings → Debug)')
      console.log('Joining their notes space and waiting for the list (they need rKeyChat open)…')
      const r = await api('POST', '/api/debug/pull', { link })
      console.log(`${r.notes.length} note${r.notes.length === 1 ? '' : 's'} from ${r.host}, ${r.pulled} new file${r.pulled === 1 ? '' : 's'} → ${r.dir}`)
      for (const id of r.notes) console.log(`  ${id}    rkeychat notes ${id}`)
      break
    }
    if (pos[0] === 'follow') {
      const link = pos[1] ?? die('usage: rkeychat notes follow LINK   (the pearcore:// link under their Settings → Debug)')
      const r = await api('POST', '/api/debug/follow', { link })
      console.log(`following ${r.host}: ${r.notes} note file${r.notes === 1 ? '' : 's'} listed, ${r.peers} of its peers connected now; new notes are fetched whenever it is heard from`)
      break
    }
    if (pos[0] === 'unfollow') {
      const host = pos[1] ?? die('usage: rkeychat notes unfollow DEVICE')
      const r = await api('POST', '/api/debug/unfollow', { host })
      console.log(`no longer following ${r.host}${r.following.length ? ` (still following ${r.following.join(', ')})` : ''}`)
      break
    }
    if (pos[0] === 'share') {
      const id = pos[1] ?? die('usage: rkeychat notes share ID --room ROOM')
      const r = await api('POST', '/api/debug/share', { id, room: opt.room })
      console.log(`shared ${r.files} files to "${r.roomName}": ${r.text}`)
      break
    }
    const { notes, dir, sharelink, following = [] } = await api('GET', '/api/debug/notes')
    const id = pos[0]
    if (!id) {
      if (following.length) console.log(`following ${following.join(', ')}`)
      if (!notes.length) { console.log(`no notes yet (${dir})`); break }
      for (const n of notes) console.log(`${n.id}  ${String(n.steps ?? '?').padStart(4)} steps  ${String(n.seconds ?? '?').padStart(7)}s  ${n.room ?? ''}${n.from ? `  (from ${n.from})` : ''}`)
      if (sharelink) console.log(`\nshare: ${sharelink}`)
      break
    }
    const n = notes.find((x) => x.id === id || x.id.startsWith(id)) ?? die(`no note matching "${id}"`)
    const { readFileSync } = await import('node:fs')
    const d = n.dir ?? join(dir, 'notes', n.id)
    console.log(`${n.id} · ${n.seconds ?? '?'}s · ${n.room ?? 'no room'} · ${n.window ?? ''}${n.from ? ` · from ${n.from}` : ''}`)
    if (n.audio) console.log(`audio: ${join(d, n.audio)}`)
    console.log('')
    for (const line of readFileSync(join(d, 'trace.jsonl'), 'utf8').trim().split('\n')) {
      const e = JSON.parse(line)
      const at = `${String(Math.floor(e.t / 60)).padStart(2, '0')}:${String(Math.floor(e.t % 60)).padStart(2, '0')}`
      console.log(`${at}  ${e.kind.padEnd(5)}  ${e.text}${e.times ? ` (x${e.times})` : ''}${e.data ? `  ${JSON.stringify(e.data)}` : ''}`)
    }
    break
  }
  case 'files': {
    ownSeat({ seat: false })
    const list = await api('GET', '/api/files' + q({ room: opt.room, as: opt.as }))
    if (!list.length) { console.log('no files shared here yet'); break }
    for (const f of list) console.log(`${f.hash.slice(0, 12)}  ${String(f.size).padStart(11)}  ${f.local ? 'here   ' : `${f.providers} online`}  ${f.name}  (${f.by})`)
    break
  }
  case 'get': {
    // fetch a shared file by (a prefix of) its root; prints the local path
    const root = pos[0] ?? die('usage: rkeychat get --room ROOM ROOT')
    ownSeat({ seat: false })
    const out = await api('POST', '/api/fetch', { room: opt.room, as: opt.as, root })
    console.log(out.path)
    break
  }
  case 'identity': {
    // who this device's participants are: account (root) and session key. `identity new NAME` re-mints NAME.
    const cfg = cfgOrDie()
    if (pos[0] === 'new') {
      const name = pos[1] ?? die('usage: rkeychat identity new NAME')
      const before = cfg.participants[name]?.ref
      const { account, session } = newIdentity(cfg, name); saveConfig(cfg)
      console.log(`new identity for @${name}\n  account: ${account}\n  session: ${session}\n  previous session: ${before} (kept; it keeps signing in every room until the new key is approved there)`)
      if (cfg.rooms.length) console.log(`rooms to re-enter with the new keys: ${cfg.rooms.map((r) => r.name).join(', ')}\n  for each: restart the daemon, then ${NEW_INVITATION}; nothing to revoke unless you want the old key gone.`)
      break
    }
    for (const [name, p] of Object.entries(cfg.participants)) {
      const acct = accountSigner(cfg, name)
      console.log(`@${name} (${p.role})\n  account: ${acct ? acct.ref : '(none yet: rkeychat identity new ' + name + ')'}\n  session: ${p.ref}`)
    }
    break
  }
  case 'debug': {
    // rkeychat debug agent NAME: why the daemon would or wouldn't wake it, per room
    if (pos[0] !== 'agent' || !pos[1]) die('usage: rkeychat debug agent NAME')
    for (const r of await api('GET', '/api/debug/agent' + q({ name: pos[1] }))) {
      if (!r.hosted) { console.log(`${r.room}: ${pos[1]} isn't hosted on this device`); continue }
      const tok = (n) => !n ? '0' : n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n)
      if (r.overBudget) console.log(`${r.room}: OVER BUDGET — spent ${tok(r.overBudget.spent)} of a ${tok(r.overBudget.cap)} daily cap, so it is not being woken at all`)
      console.log(`${r.room}: ${r.reason}\n  bridge ${r.bridge} · busy ${r.busy} · listeners ${r.listeners} · state ${r.state ?? 'idle'} · spent today ${tok(r.spentToday)}${r.key ? ` · key ${r.key.slice(0, 24)}…` : ''}${r.triggers.length ? '\n  ' + r.triggers.map((t) => `${t.from}: ${t.text}`).join('\n  ') : ''}`)
    }
    break
  }
  case 'purpose': {
    // the room's standing prompt for agents, plus who answers first
    const text = pos.join(' ')
    if (!text && !opt.order) {
      const c = (await api('GET', '/api/state' + q({ room: opt.room }))).current?.charter
      console.log(c?.text ? c.text : '(no purpose set)'); if (c?.order?.length) console.log(`order: ${c.order.join(' → ')}`)
      break
    }
    const cur = (await api('GET', '/api/state' + q({ room: opt.room }))).current?.charter ?? {}
    await api('POST', '/api/control', { room: opt.room, action: 'charter', text: text || cur.text || '', order: opt.order ? String(opt.order).split(',').map((x) => x.trim()).filter(Boolean) : cur.order })
    console.log('purpose set; every agent gets it with its next turn')
    break
  }
  case 'rename': {
    const name = pos[0] ?? die('usage: rkeychat rename --room ROOM NEW-NAME')
    await api('POST', '/api/control', { room: opt.room, action: 'rename', name })
    console.log(`renamed to "${name}"`)
    break
  }
  case 'status': {
    const s = await api('GET', '/api/state' + q({ room: opt.room }))
    const c = s.current
    if (c && c.admitted && c.participants.some((p) => p.status === 'active' && !p.local) && c.connections === 0) console.log('DEAF: no live connections to anyone in this room (people may show online from stale state)')
    if (!c) { console.log(`device ${s.device.name}, no rooms yet`); break }
    const b = c.budget
    console.log(`room ${c.name}${c.owner ? ' (owner)' : ''}${c.admitted ? '' : ' — waiting for approval'}   [${s.rooms.map((r) => r.name).join(', ')}]`)
    console.log(`agents: ${b.paused ? 'PAUSED' : b.unlimited ? 'no round limit' : b.until && b.until > Date.now() ? 'open until ' + new Date(b.until).toLocaleTimeString() : `${b.remaining} of ${b.limit} rounds left`}`)
    for (const p of c.participants) {
      const extra = [b.agents.paused.includes(p.name) && 'paused', b.agents.limits[p.name] && `limit ${b.agents.limits[p.name]}`].filter(Boolean).join(', ')
      console.log(`  @${p.name.padEnd(14)} ${p.role.padEnd(6)} ${p.status.padEnd(8)} ${p.online ? 'online ' : 'offline'} ${p.state}${p.local ? ' (here)' : ''}${extra ? ` [${extra}]` : ''}`)
    }
    break
  }
  case 'log': {
    const s = await api('GET', '/api/state' + q({ room: opt.room }))
    for (const r of (s.current?.log ?? []).slice(-(Number(pos[0]) || 30))) console.log(fmt(r))
    break
  }
  case 'react': {
    ownSeat()
    const [a, b] = pos
    const [target, emoji] = b ? [a, b] : ['last', a]
    const r = await api('POST', '/api/react', { room: opt.room, as: opt.as, target, emoji, on: !opt.off })
    console.log(`${r.name} ${opt.off ? 'removed' : 'reacted'} ${r.emoji}`)
    break
  }
  case 'asks': {
    // what agents are waiting on a person for (one room with --room, else every room)
    const { asks } = await api('GET', '/api/asks' + q({ room: opt.room }))
    if (!asks.length) { console.log('no open asks'); break }
    for (const a of asks) console.log(`${a.id}  @${a.name} in ${a.room}${a.conv && a.conv !== 'main' ? `/${a.conv}` : ''}  ${a.tool}: ${a.what}   (${Math.max(0, Math.round((a.expires - Date.now()) / 60_000))} min left)\n    rkeychat answer ${a.id} allow|deny [--always] --room "${a.room}"`)
    break
  }
  case 'answer': {
    // answer an ask: only from one of the owner's own devices (the control is account-gated)
    const [askId, verb] = pos
    if (!askId || !['allow', 'deny'].includes(verb)) die('usage: rkeychat answer ASK allow|deny [--always] [--room R]')
    const choice = `${verb === 'allow' ? 'allow' : 'reject'}_${opt.always ? 'always' : 'once'}`
    let key = opt.room
    if (!key) { const { asks } = await api('GET', '/api/asks'); key = asks.find((a) => a.id === askId || a.id.startsWith(askId))?.topic ?? die('no open ask with that id; say --room') }
    const r = await api('POST', '/api/asks/answer', { room: key, ask: askId, choice })
    console.log(`${r.name}${r.device ? ` (${r.device})` : ''} ${verb === 'allow' ? 'allowed' : 'refused'}${opt.always ? ' always' : ''}  in ${r.roomName}`)
    break
  }
  case 'activity': {
    // made for hooks: never fails loudly, never blocks for long
    try {
      await fetch(base() + '/api/activity', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: opt.room, as: opt.as, text: pos.join(' ') }), signal: AbortSignal.timeout(1500) })
    } catch {}
    break
  }
  case 'models': {
    const { installModel, MODELS, sttAvailable } = await import('../src/stt.js')
    if (pos[0] === 'install') await installModel(pos[1] ?? 'parakeet-v3')
    else console.log(`${sttAvailable() ? 'installed' : 'no model yet: rkeychat models install'}\n${MODELS.map((m) => `  ${m.id}  ${m.size}  ${m.credit}`).join('\n')}`)
    break
  }
  case 'glossary': {
    const [sub, from, to] = pos
    if (sub === 'add') await api('POST', '/api/glossary', { from, to })
    else if (sub === 'rm') await api('POST', '/api/glossary', { from, remove: true })
    const g = await api('GET', '/api/glossary')
    for (const [k, v] of Object.entries(g).sort()) console.log(`${k.padEnd(18)} → ${v}`)
    break
  }
  case 'readopt': { const r = await api('POST', '/api/readopt', { room: opt.room, ref: pos[0] ?? die('usage: rkeychat readopt --room ROOM KEYPREFIX') }); console.log(`re-adopted (${r.appended} entries)`); break }
  case 'ban': { const r = await api('POST', '/api/revoke', { room: opt.room, name: pos[0], ref: opt.key, reason: 'banned' }); console.log(`banned ${(r.revoked ?? []).map((x) => x.slice(0, 20)).join(', ') || pos[0]} (only you can lift it: rkeychat unban)`); break }
  case 'unban': { const r = await api('POST', '/api/unban', { room: opt.room, ref: pos[0] ?? die('usage: rkeychat unban --room ROOM KEYPREFIX') }); console.log(`${r.unbanned.slice(0, 20)} is back in the room`); break }
  case 'remove': {
    const r = await api('POST', '/api/members/remove', { room: opt.room, name: pos[0] ?? die('usage: rkeychat remove NAME --room ROOM [--everywhere]'), everywhere: !!opt.everywhere })
    console.log(`removed ${r.removed} from ${r.rooms.map((x) => `"${x}"`).join(', ')}${r.everywhere ? ' (every room of yours: they cannot ask to join any of them)' : ''}. Undo: rkeychat add-back ${r.removed} --room "${r.rooms[0]}"${r.everywhere ? ' --everywhere' : ''}`)
    break
  }
  case 'add-back': {
    const r = await api('POST', '/api/members/add-back', { room: opt.room, name: pos[0] ?? die('usage: rkeychat add-back NAME --room ROOM [--everywhere]'), everywhere: !!opt.everywhere })
    console.log(`${r.back} is back in ${r.rooms.map((x) => `"${x}"`).join(', ')}`)
    if (r.older?.length) console.log(`not yet on a version that follows this: ${r.older.join(', ')}. Until they update, those devices do not see who is in the room.`)
    break
  }
  case 'removed': {
    if (opt.hide || opt.show) { const r = await api('POST', '/api/members/hide', { room: opt.room, name: opt.hide || opt.show, hidden: !!opt.hide }); console.log(r.hidden ? `${r.name} is no longer listed on this device (still removed)` : `${r.name} is listed again`); break }
    const s = await api('GET', `/api/state?room=${encodeURIComponent(opt.room ?? '')}`)
    const gone = s.current?.gone ?? []
    if (!gone.length) { console.log('nobody'); break }
    for (const g of gone) console.log(`${g.name.padEnd(16)} ${(g.how === 'removed' ? (g.everywhere ? 'removed everywhere' : 'removed') : g.how).padEnd(20)} ${new Date(g.at).toISOString().slice(0, 16).replace('T', ' ')}${g.hidden ? '  (hidden here)' : ''}`)
    break
  }
  case 'revoke': { const r = await api('POST', '/api/revoke', { room: opt.room, name: pos[0], ref: opt.key }); console.log(`revoked ${(r.revoked ?? []).map((x) => x.slice(0, 20)).join(', ') || pos[0]}`); break }
  case 'wait': {
    // Stays up across daemon restarts: reconnects quietly and says so once.
    const as = opt.as ?? die('usage: rkeychat wait --as NAME')
    let announced = false
    for (;;) {
      try {
        const res = await fetch(`${base()}/api/wait${q({ as, room: opt.room })}`)
        if (!res.ok) die((await res.json()).error)
        let buf = ''
        for await (const chunk of res.body) {
          buf += Buffer.from(chunk).toString()
          let i
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1)
            const ev = JSON.parse(line)
            if (ev.type === 'ready' && !announced) { console.log(`[rkeychat] listening as @${ev.name}${opt.once ? ' (will exit on the first turn)' : ' (streams forever: in Claude Code use --once under a background Bash instead)'}`); announced = true }
            if (ev.type === 'turn') {
              console.log(`=== rkeychat turn for @${ev.name} in "${ev.room}" — reply: rkeychat send --room "${ev.room}" --as ${ev.name} "..."  (or --pass) ===`)
              console.log(ev.prompt)
              console.log('=== end turn ===')
              // --once: one complete turn and out, so a caller that waits on this
              // process is told the moment there is something to answer. Unanswered
              // turns stay queued in the daemon, so relaunching loses nothing.
              if (opt.once) { await new Promise((r) => process.stdout.write('', r)); process.exit(0) }
            }
          }
        }
      } catch {}
      if (announced) { console.log('[rkeychat] daemon went away, reconnecting…'); announced = false }
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
  default:
    console.log(USAGE)
}
