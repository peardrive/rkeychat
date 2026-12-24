/**
 * Daemon records → PearKit chat shapes.
 */
import type { AskAnswer, AskChoice, ChatMessage } from '../kit';
import { askStatus, type FoldedAsk } from 'pearkit';
import type { Attachment, Reactions, Rec } from '../types';
import { autoWords, permissionModeOf, runLine } from './seatSettings';

/** Where the daemon serves an attachment: a shared file by its hash (fetched from the room on demand), a voice memo as a blob. */
export function attachmentUrl(a: Attachment, topic: string | null | undefined): string {
  if (a.url) return a.url;
  const room = topic ? `room=${encodeURIComponent(topic)}` : '';
  if (a.kind === 'file') return `/api/file/${a.hash.slice(0, 16)}/${encodeURIComponent(a.name ?? 'file')}${room ? `?${room}` : ''}`;
  return `/api/blob/${a.hash}?${[room, a.mime ? `mime=${encodeURIComponent(a.mime)}` : ''].filter(Boolean).join('&')}`;
}

/**
 * `state` is given for a file that is not on this device and does not come by itself (`away`), or that is coming
 * after a touch (`fetching`): it then has nothing to draw or open, so drawing the message does not pull it down.
 */
export function attachmentOf(a: Attachment, topic?: string | null, state?: 'away' | 'fetching'): NonNullable<ChatMessage['attachments']>[number] {
  const audio = a.kind !== 'file';
  if (state && !audio) return { id: a.hash, name: a.name ?? 'File', size: a.size, kind: a.mime?.startsWith('image/') ? 'image' : a.mime?.startsWith('video/') ? 'video' : undefined, mime: a.mime, width: a.w, height: a.h, state };
  const url = attachmentUrl(a, topic);
  const kind = audio ? 'audio' : a.mime?.startsWith('image/') ? 'image' : a.mime?.startsWith('video/') ? 'video' : undefined;
  return {
    id: a.hash,
    name: a.name ?? (audio ? 'Voice memo' : 'File'),
    size: a.size,
    kind,
    mime: a.mime,
    url,
    thumbnail: kind === 'image' ? url : undefined,
    width: a.w,
    height: a.h,
  };
}

export function reactionsOf(reactions: Reactions | undefined, id: string, me: string | null): ChatMessage['reactions'] {
  const r = reactions?.[id];
  if (!r) return undefined;
  const out = Object.entries(r)
    .filter(([, names]) => names.length)
    .map(([emoji, names]) => ({ emoji, count: names.length, mine: !!me && names.includes(me) }));
  return out.length ? out : undefined;
}

const CHOICE_WORDS: Record<string, string> = { allow_once: 'allowed once', allow_always: 'allowed for this project', reject_once: 'refused', reject_always: 'refused always' };

/** A control as one muted line: an answer to an ask, a rename, a budget change. */
export function controlLine(rec: Rec): string {
  if (rec.action === 'answer') return `${rec.name}: ${CHOICE_WORDS[rec.choice ?? ''] ?? rec.choice ?? 'answered'}`;
  if (rec.action === 'rename') return `${rec.name} renamed the project`;
  if (rec.action === 'charter') return `${rec.name} changed the charter`;
  // the account moved to a new key (docs/moving-the-account-key.md): the line everyone in the project reads
  if (rec.action === 'takeover') return `The account of ${rec.name} moved to a new key`;
  // a seat's settings: the request from one of the owner's devices, then the host's word on how the bot now runs
  if (rec.action === 'seat' && rec.seat?.arrived) return `@${rec.agent} joined · ${permissionModeOf(rec.seat.permissionMode).label}`;
  if (rec.action === 'seat') return rec.seat?.applied ? `@${rec.agent} now runs: ${runLine(rec.seat)}` : `${rec.name} changed @${rec.agent}'s settings`;
  // the room's cap on Auto
  if (rec.action === 'auto') { const w = autoWords(rec.auto); return w ? `${rec.name} capped Auto in this project at ${w}` : `${rec.name} lifted the Auto cap`; }
  // the round budget (src/turns.js)
  const n = Number(rec.n) || 0;
  if (rec.action === 'rounds') return n ? `${rec.name} set ${n} ${n === 1 ? 'round' : 'rounds'} per message` : `${rec.name} put the default rounds back`;
  if (rec.action === 'extend') return `${rec.name} gave ${n || 1} more ${n === 1 ? 'round' : 'rounds'}`;
  if (rec.action === 'unlimited') return `${rec.name} lifted the round limit`;
  if (rec.action === 'until') return `${rec.name} opened the agents for a while`;
  if (rec.action === 'reset') return `${rec.name} reset the rounds`;
  if (rec.action === 'limit') return n ? `${rec.name} limited @${rec.agent} to ${n} ${n === 1 ? 'post' : 'posts'} per message` : `${rec.name} lifted @${rec.agent}'s post limit`;
  if (rec.action === 'pause') return `${rec.name} paused ${rec.agent ? `@${rec.agent}` : 'the agents'}`;
  if (rec.action === 'resume') return `${rec.name} resumed ${rec.agent ? `@${rec.agent}` : 'the agents'}`;
  return `${rec.name}: ${rec.action ?? 'control'}`;
}

/** A message, an activity record, an ask or a control as the chat list shows it. */
export function toChatMessage(rec: Rec, opts: { me?: string | null; reactions?: Reactions; topic?: string | null; fileState?: (a: Attachment) => 'away' | 'fetching' | undefined } = {}): ChatMessage {
  const system = rec.kind === 'activity' || rec.kind === 'control' || rec.kind === 'fold';
  const ask = rec.kind === 'ask';
  return {
    id: rec.id,
    author: { id: rec.name, name: rec.name, agent: !rec.human },
    ts: rec.ts,
    // A record may carry no text at all (an attachment-only message, an older redaction): Markdown needs a string.
    text: rec.kind === 'activity' ? `${rec.name}: ${rec.text ?? ''}` : rec.kind === 'fold' ? `${rec.name} ${rec.text ?? ''}` : rec.kind === 'control' ? controlLine(rec) : ask ? `asks for ${rec.tool ?? 'a tool'}: ${rec.what ?? ''}` : rec.text ?? '',
    re: rec.re?.length ? rec.re : undefined,
    reactions: system ? undefined : reactionsOf(opts.reactions, rec.id, opts.me ?? null),
    attachments: rec.att?.length ? rec.att.map((a) => attachmentOf(a, opts.topic, opts.fileState?.(a))) : undefined,
    pending: rec.pending || undefined,
    redacted: rec.redacted ? true : undefined,
    system: system || undefined,
  };
}

/** Messages and this conversation's activity, merged in time order. */
export function mergeThread(messages: Rec[], activity: Rec[]): Rec[] {
  if (!activity.length) return messages;
  const seen = new Set(messages.map((m) => m.id));
  const extra = activity.filter((a) => !seen.has(a.id));
  const all = [...messages, ...extra];
  // Pending sends stay at the tail; everything else by time.
  return all.sort((a, b) => Number(!!a.pending) - Number(!!b.pending) || a.ts - b.ts);
}

/**
 * What the conversation does not show as a line of its own: a seat's settings (the request and the host's echo
 * live on the bot's profile, and a host echoes them into every room its seats sit in), and the answer to an ask
 * (the ask's card says who answered and how). Both still arrive and are kept; `pairAsks` reads the answers.
 */
export function inThread(rec: Rec): boolean {
  // the one seat record that is a line: an agent's arrival, with its mode (calm.ts, roomChange)
  if (rec.kind === 'control' && rec.action === 'seat' && rec.seat?.arrived) return true;
  return rec.kind !== 'control' || (rec.action !== 'seat' && rec.action !== 'answer');
}

export type PairedAsk = { rec: Rec; answer: AskAnswer | null };

/** The asks of a thread, each with its answer when one came (the first admitted 'answer' control wins). */
export function pairAsks(items: Rec[]): Map<string, PairedAsk> {
  const out = new Map<string, PairedAsk>();
  for (const r of items) if (r.kind === 'ask') out.set(r.id, { rec: r, answer: null });
  for (const r of items) {
    if (r.kind !== 'control' || r.action !== 'answer' || !r.ask) continue;
    const a = out.get(r.ask);
    if (a && !a.answer) a.answer = { choice: r.choice as AskChoice, by: r.name, device: r.device || undefined, ts: r.ts };
  }
  return out;
}

/** One line of a fold, as it opens: a step, an ask with its answer, or a note (a seat or a cap changed). */
export type FoldItem = { id: string; kind: 'step' | 'ask' | 'note'; text: string; status?: FoldedAsk['status']; by?: string | null };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The fold's one line: what happened, counted ("12 steps · 3 permissions, 2 allowed, 1 refused · 1 setting"). */
export function foldLine(items: FoldItem[]): string {
  const steps = items.filter((i) => i.kind === 'step').length;
  const asks = items.filter((i) => i.kind === 'ask');
  const notes = items.filter((i) => i.kind === 'note').length;
  const parts: string[] = [];
  if (steps) parts.push(plural(steps, 'step'));
  if (asks.length) {
    const n = (st: string) => asks.filter((x) => x.status === st).length;
    const said = [n('allowed') && `${n('allowed')} allowed`, n('refused') && `${n('refused')} refused`, n('lapsed') && `${n('lapsed')} lapsed`].filter(Boolean);
    parts.push(said.length === 1 && n('allowed') === asks.length ? `${plural(asks.length, 'permission')}, all allowed` : `${plural(asks.length, 'permission')}${said.length ? `, ${said.join(', ')}` : ''}`);
  }
  if (notes) parts.push(plural(notes, 'setting'));
  return parts.join(' · ');
}

/**
 * Collapse the quiet stretches of a thread (Guy, 2026-12-08: "between one of my pearcore links at 4:37 and the leaf
 * note agent response at 4:39, I have an entire page ... of just different updates for what the agent did ... it
 * should literally always just take up essentially one line ... and then I should be able to expand to see the
 * details"). Everything between two messages that is not an open ask (the agent's steps, the asks answered or
 * lapsed, the seat and Auto lines) is ONE `fold` record, its line counting what is in it and opening to one line
 * per item. An open ask stands as its card. At the end of the thread, while the agent works, the fold's line says
 * what it is doing now (the last step). "All steps" in the UI turns the folding off.
 */
export function collapseActivity(items: Rec[], asks: Map<string, PairedAsk> = new Map(), now = Date.now()): Rec[] {
  const status = (r: Rec) => askStatus({ expires: r.expires ?? 0 }, asks.get(r.id)?.answer ?? null, now);
  const quiet = (r: Rec) => r.kind === 'activity' || r.kind === 'control' || (r.kind === 'ask' && status(r) !== 'open');
  const item = (r: Rec): FoldItem =>
    r.kind === 'ask'
      ? { id: r.id, kind: 'ask', text: `${r.tool ?? 'a tool'}: ${r.what ?? ''}`, status: status(r), by: asks.get(r.id)?.answer?.by ?? null }
      : r.kind === 'control'
        ? { id: r.id, kind: 'note', text: controlLine(r) }
        : { id: r.id, kind: 'step', text: r.text ?? '' };
  let lastMsg = -1;
  items.forEach((r, i) => { if (r.kind === 'msg') lastMsg = i; });
  const out: Rec[] = [];
  let run: Rec[] = [];
  let runStart = 0;
  const flush = (tail: boolean) => {
    if (!run.length) return;
    const list = run.map(item);
    const first = run[0];
    // the agent that worked (a step's or an ask's author), else whoever wrote the first line
    const who = run.find((r) => r.kind !== 'control')?.name ?? first.name;
    const folded: FoldedAsk[] = run.filter((r) => r.kind === 'ask').map((r) => ({ id: r.id, tool: r.tool ?? 'a tool', what: r.what ?? '', status: status(r), by: asks.get(r.id)?.answer?.by ?? null }));
    const lastStep = [...run].reverse().find((r) => r.kind === 'activity');
    const line = foldLine(list);
    out.push({ ...first, name: who, kind: 'fold', id: `${first.id}~fold`, text: line, fold: { asks: folded, steps: list.filter((i) => i.kind === 'step').length, items: list, live: tail && lastStep ? lastStep.text ?? null : null } });
    run = [];
  };
  items.forEach((r, i) => {
    if (quiet(r)) {
      if (!run.length) runStart = i;
      run.push(r);
    } else {
      flush(runStart > lastMsg);
      out.push(r);
    }
  });
  flush(runStart > lastMsg);
  return out;
}
