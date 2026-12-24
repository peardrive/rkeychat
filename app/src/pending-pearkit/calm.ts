/**
 * The calm conversation: it shows the question and the answer, and nothing else until a message is held (Guy,
 * 2026-12-19: "Almost nothing, except the question answer will be shown in the normal mode. And yet all the other
 * details and reactions are still just one simple click away"). Proposed as `calm` (five options), picked as a mix on
 * 2026-12-20 (docs/ROADMAP.md); drawn by CalmRow, CalmHeld and CalmLine beside this file.
 *
 * What is here is the part with no drawing in it: which records the conversation shows, which steps go behind which
 * answer, the two words of the line above the field, and the lines for a change in the project.
 *  - A step ("Bash: npm test"), a settled permission: behind the answer they led to, shown by Details.
 *  - "woken by ...", "got a turn", "answered": nowhere (his words: "from the idea of waking is useless").
 *  - A change in the project (an agent paused, resumed, brought in, dismissed; the project renamed; the account moved):
 *    one small grey line, where it happened. The budget and the settings of a seat: no line ("Generic agent actions
 *    don't need a visible record").
 *  - An agent that arrives: the same small line, its name and its mode, "@claude joined · Auto" (Guy, 2026-12-24:
 *    "one little indicator (please no verbosity here, simple and short is best) when the agent spawns with its
 *    announcement and mode"). Its host writes it once (`seat.arrived`).
 *  - A permission that still waits: a card in the conversation (Guy, 2026-12-21: "Permission request as a card").
 */
import { askStatus } from 'pearkit';
import type { PairedAsk } from '../store/mapping';
import type { Rec } from '../types';

export type CalmStep = { id: string; ts: number; kind: 'step' | 'ask'; text: string; status?: 'open' | 'allowed' | 'refused' | 'lapsed'; by?: string | null };

export interface CalmThread {
  /** The records the conversation draws: messages, the changes that matter, and the permissions that wait. */
  shown: Rec[];
  /** An answer's id, and what its agent did to get there. */
  steps: Map<string, CalmStep[]>;
  /** A change in the project: the record's id and its line. */
  notes: Map<string, string>;
  /** An agent still at work: its name and its latest step. */
  live: Map<string, string>;
  /** The permissions that wait for an answer, oldest first. */
  open: Rec[];
}

/** Steps that say nothing a person needs: the wake-up, the turn, the bare end of one. */
const NOISE = /^(woken by |got a turn\b|answered$|interrupted$)/i;
/** The changes in a project that get a line. `admit` and `dismiss` are drawn for the proposal; the daemon writes none yet. */
const ROOM_CHANGES = new Set(['pause', 'resume', 'rename', 'charter', 'takeover', 'admit', 'dismiss']);

/** The modes by the names on the agent's pill. */
const MODE_WORDS: Record<string, string> = { default: 'Ask', acceptEdits: 'Edits', plan: 'Plan', auto: 'Auto' };

/** An agent's arrival in the project: the one seat record that is drawn. */
export const isArrival = (rec: Rec): boolean => rec.kind === 'control' && rec.action === 'seat' && !!rec.seat?.arrived && !!rec.agent;

/** The line for a change in the project, or null for a record that gets none. */
export function roomChange(rec: Rec, me?: string | null): string | null {
  if (isArrival(rec)) {
    const mode = MODE_WORDS[rec.seat?.permissionMode ?? ''];
    return mode ? `@${rec.agent} joined · ${mode}` : `@${rec.agent} joined`;
  }
  if (rec.kind !== 'control' || !ROOM_CHANGES.has(rec.action ?? '')) return null;
  const who = me && rec.name === me ? 'You' : rec.name;
  const agent = rec.agent ? `@${rec.agent}` : 'the agents';
  switch (rec.action) {
    case 'pause': return `${who} paused ${agent}`;
    case 'resume': return `${who} resumed ${agent}`;
    case 'admit': return `${who} brought in ${agent}`;
    case 'dismiss': return `${who} dismissed ${agent}`;
    case 'rename': return `${who} renamed the project`;
    case 'charter': return `${who} changed the charter`;
    default: return `The account of ${rec.name} moved to a new key`;
  }
}

export function calmThread(items: Rec[], asks: Map<string, PairedAsk> = new Map(), opts: { me?: string | null; now?: number } = {}): CalmThread {
  const now = opts.now ?? Date.now();
  const out: CalmThread = { shown: [], steps: new Map(), notes: new Map(), live: new Map(), open: [] };
  // what each agent has done since its last answer
  const waiting = new Map<string, CalmStep[]>();
  const add = (name: string, s: CalmStep) => waiting.set(name, [...(waiting.get(name) ?? []), s]);
  for (const r of items) {
    if (r.kind === 'msg') {
      out.shown.push(r);
      const done = r.human ? undefined : waiting.get(r.name);
      if (done?.length) out.steps.set(r.id, done);
      if (!r.human) waiting.delete(r.name);
    } else if (r.kind === 'activity') {
      if (!NOISE.test(r.text ?? '')) add(r.name, { id: r.id, ts: r.ts, kind: 'step', text: r.text ?? '' });
    } else if (r.kind === 'ask') {
      const status = askStatus({ expires: r.expires ?? 0 }, asks.get(r.id)?.answer ?? null, now);
      if (status === 'open') {
        out.open.push(r);
        out.shown.push(r);
      } else {
        add(r.name, { id: r.id, ts: r.ts, kind: 'ask', text: `${r.tool ?? 'a tool'}: ${r.what ?? ''}`, status, by: asks.get(r.id)?.answer?.by ?? null });
      }
    } else if (r.kind === 'control') {
      const line = roomChange(r, opts.me);
      if (line) {
        out.shown.push(r);
        out.notes.set(r.id, line);
      }
    } else {
      out.shown.push(r);
    }
  }
  for (const [name, list] of waiting) {
    const last = [...list].reverse().find((s) => s.kind === 'step');
    if (last) out.live.set(name, last.text);
  }
  return out;
}

/**
 * What an agent is doing, in the fewest words (Guy: "the simplest possible mechanism of explaining what it's doing
 * browsing the web, Thinking, Working, Running tests"). The daemon's steps read "<Tool>: <what>" (src/acp.js).
 */
export function phraseOf(step: string | null | undefined): string {
  const t = (step ?? '').trim();
  if (!t || /^(started|resumed|model:|permission mode)/i.test(t)) return 'Thinking';
  if (/^asks for /i.test(t)) return 'Waiting for you';
  if (/^reading\b/i.test(t)) return 'Reading';
  const [, tool = '', what = ''] = /^(?:allowed(?: \(auto\))? )?([A-Za-z_]+):\s*(.*)$/.exec(t) ?? [];
  const k = tool.toLowerCase();
  if (/^(webfetch|websearch|fetch|browser|web)/.test(k) || /^https?:\/\//.test(what)) return 'Browsing the web';
  if (/^(bash|shell|terminal|execute|run)$/.test(k)) {
    if (/\b(test|tests|vitest|jest|pytest|playwright)\b/i.test(what)) return 'Running tests';
    if (/\b(build|tsc|compile|bundle)\b/i.test(what)) return 'Building';
    return 'Running a command';
  }
  if (/^(read|grep|glob|ls|search|find)$/.test(k)) return 'Reading';
  if (/^(edit|write|multiedit|notebookedit)$/.test(k)) return 'Writing';
  if (k === 'todowrite') return 'Planning';
  return 'Working';
}

/**
 * The line at the end of the conversation while an agent works: "@claude is searching" (Guy, 2026-12-23: "when it's
 * looking stuff up online it says 'bot is searching', or when it's writing code it says 'bot is programming' or
 * 'building'").
 */
const DOING: Record<string, string> = { Thinking: 'thinking', 'Browsing the web': 'searching', 'Running tests': 'running tests', Building: 'building', 'Running a command': 'running a command', Reading: 'reading', Writing: 'programming', Planning: 'planning', Working: 'working', 'Waiting for you': 'waiting for you' };
export function doingWords(who: string, step: string | null | undefined): string {
  return `@${who} is ${DOING[phraseOf(step)] ?? 'working'}`;
}

/** How long the work took, from the first step to the answer: "48 s", "3 min". */
export function tookWords(steps: CalmStep[], answered: number): string {
  if (!steps.length) return '';
  const s = Math.max(1, Math.round((answered - steps[0]!.ts) / 1000));
  return s < 90 ? `${s} s` : `${Math.round(s / 60)} min`;
}

/** When a message was posted, for the held message: "Today 2:41 PM", "Tue 9:05 AM", "Dec 3, 9:05 AM". */
export function whenWords(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (x: number) => new Date(x).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(ts)) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
}

/**
 * The first line of a held message's list (Guy, 2026-12-20: "the top line in the options is the time. And, you know,
 * whatever extra details are needed"): when it was posted, and for an answer how long its agent worked.
 */
export function heldWords(ts: number, steps: CalmStep[], now = Date.now()): string {
  const took = tookWords(steps, ts);
  return took ? `${whenWords(ts, now)} · worked ${took}` : whenWords(ts, now);
}

/** The head of the steps on the Details page: "Thought for 16 s · 1 step". */
export function workWords(steps: CalmStep[], answered: number): string {
  const n = steps.length;
  return n ? `Thought for ${tookWords(steps, answered)} · ${n} ${n === 1 ? 'step' : 'steps'}` : '';
}

/** One step, split for its line in Details: the tool, what it did, and how long after the first step. */
export function stepParts(step: CalmStep, first: number): { at: string; tool: string; what: string } {
  const s = Math.max(0, Math.round((step.ts - first) / 1000));
  const at = s < 100 ? `+${s}s` : `+${Math.round(s / 60)}m`;
  const [, tool = '', what = ''] = /^(?:allowed(?: \(auto\))? )?([A-Za-z_]+):\s*(.*)$/s.exec(step.text) ?? [];
  if (step.kind === 'ask') {
    const said = step.status === 'allowed' ? `allowed${step.by ? ` by ${step.by}` : ''}` : step.status === 'refused' ? `refused${step.by ? ` by ${step.by}` : ''}` : 'no answer';
    return { at, tool: 'Asked', what: `${step.text} (${said})` };
  }
  return tool ? { at, tool, what } : { at, tool: 'Step', what: step.text };
}

/** Why nobody answers here, in the fewest words, for the line above the field (the whole of it: store/silence.ts). */
export function awayWords(s: { why: string; device?: string | null; here?: boolean | null; on?: boolean | null; error?: string | null } | null | undefined): string | null {
  if (!s) return null;
  const where = s.here ? 'this computer' : (s.device ?? null);
  switch (s.why) {
    case 'none': return 'No agent here';
    case 'starting': return s.error ? 'The agent did not start' : s.on === false ? (where ? `Starts when ${where} is on` : 'Starts when its computer is on') : where ? `Starting on ${where}` : 'Starting';
    case 'away': return where ? `Away · ${where} is off` : 'Away';
    case 'forgotten': return 'Not running';
    case 'waiting': return 'Coming back';
    case 'signed-out': return 'Signed out';
    case 'stopped': return 'Stopped';
    default: return 'Not answering';
  }
}
