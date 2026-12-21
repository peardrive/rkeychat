/**
 * Why nobody answers in a project, in words, with the one thing to do about it (Guy, 2026-12-12: "there was no
 * response from the agent ... We don't seem to have any UX for that"). The daemon says why (`RoomSnapshot.silence`);
 * this says it to a person. Kept apart from the drawing so it can be tested.
 */
import type { AgentNotice, FoundAgent, Silence } from '../types';

/**
 * What the button does. `add`: the add-agent steps. `back`: sign the forgotten agent in again. `sign-in`: the
 * service's sign-in. `start`: start it again. `allow`: the account key lets in again what it took out.
 */
export type SilenceFix = 'add' | 'back' | 'sign-in' | 'start' | 'allow';

export interface SilenceWords {
  title: string;
  detail: string;
  /** Null: nothing to press here; the words say what it waits for. */
  fix: { label: string; act: SilenceFix } | null;
  tone: 'neutral' | 'warning' | 'danger';
}

/** "2 hours ago", "yesterday", "5 days ago": how long a computer has been off. */
export function agoWords(at: number | null | undefined, now = Date.now()): string | null {
  if (!at) return null;
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 2) return 'a moment ago';
  if (min < 60) return `${min} minutes ago`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'an hour ago' : `${h} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

export function silenceWords(s: Silence | null | undefined, now = Date.now()): SilenceWords | null {
  if (!s) return null;
  const a = s.agent ? `@${s.agent}` : 'The agent';
  const where = s.here ? 'this computer' : (s.device ?? 'its computer');
  switch (s.why) {
    case 'none':
      return { title: 'No agent in this project', detail: 'People here can read and answer you. Nothing else will.', fix: { label: 'Add agent', act: 'add' }, tone: 'neutral' };
    case 'starting': {
      // a new project, or Add agent a moment ago: the agent is on its way (Guy, 2026-12-21: "It should be instant")
      const on = s.here ? 'this computer' : (s.device ?? 'its computer');
      if (s.error) return { title: `The agent did not start on ${on}`, detail: `It said: ${s.error.trim().replace(/\.$/, '')}. Add one again, here or on another computer.`, fix: { label: 'Add agent', act: 'add' }, tone: 'danger' };
      if (s.on === false) {
        const seen = agoWords(s.seen, now);
        return { title: `The agent starts when ${on} is on`, detail: `${seen ? `Last seen ${seen}. ` : ''}It was asked and starts by itself. Or add one on a computer that is on.`, fix: { label: 'Add agent', act: 'add' }, tone: 'neutral' };
      }
      return { title: `The agent is starting on ${on}`, detail: 'It is here in a moment. Nothing to do.', fix: null, tone: 'neutral' };
    }
    case 'forgotten':
      return {
        title: `${a} is not running`,
        detail: `Its key is still in this project's folder, on ${where}, with its place in every conversation. It comes back as itself.`,
        fix: s.here === false ? null : { label: 'Bring it back', act: 'back' },
        tone: 'warning',
      };
    case 'away': {
      const seen = agoWords(s.seen, now);
      return { title: `${a} runs on ${where}, which is off`, detail: `${seen ? `Last seen ${seen}. ` : ''}It reads what you write and answers when that computer is on again.`, fix: null, tone: 'neutral' };
    }
    case 'waiting':
      return {
        title: `${a} is coming back`,
        detail: `${s.here ? 'This computer' : (s.device ?? 'Its computer')} signs it in by itself, once ${s.holder ?? 'the device with your account key'} has seen this computer. Nothing to do here.`,
        fix: null,
        tone: 'neutral',
      };
    case 'signed-out': {
      const service = s.service ?? 'Claude';
      return {
        title: `${service} is signed out on ${where}`,
        detail: `${a} thinks with ${service}. It answers again as soon as ${where} is signed in.`,
        fix: s.here ? { label: 'Sign in', act: 'sign-in' } : null,
        tone: 'warning',
      };
    }
    case 'stopped':
      return {
        title: `${a} stopped`,
        detail: `${s.error ? `It said: ${s.error.trim().replace(/\.$/, '')}. ` : ''}${s.here ? 'Starting it again keeps its place in this conversation.' : `Start it again on ${where}.`}`,
        fix: s.here === false ? null : { label: 'Start again', act: 'start' },
        tone: 'danger',
      };
    case 'out':
      return s.here
        ? { title: `${a} was taken out`, detail: 'You undid it. Its computer cannot sign it in again until you allow it.', fix: { label: 'Allow again', act: 'allow' }, tone: 'neutral' }
        : { title: `${a} was taken out`, detail: `The account key took it out. Only ${s.device ?? 'the device with your account key'} lets it in again.`, fix: null, tone: 'neutral' };
    default:
      return null; // a reason this page does not know: say nothing rather than guess
  }
}

/** One agent's standing on its way back, in a word or three, for a pill. */
export function foundAgentWords(a: FoundAgent, waitsFor: string | null): { status: string; tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger'; done?: boolean } {
  switch (a.state) {
    case 'back':
      return { status: 'back', tone: 'success', done: true };
    case 'signing':
      return { status: 'signing in', tone: 'primary' };
    case 'waiting':
      return { status: waitsFor ? `waits for ${waitsFor}` : 'waiting', tone: 'warning' };
    case 'out':
      return { status: 'taken out', tone: 'neutral' };
    case 'barred':
      return { status: 'not allowed', tone: 'danger' };
    case 'unmatched':
      return { status: 'no project', tone: 'neutral' };
    default:
      return { status: 'found', tone: 'neutral' };
  }
}

/** The line under the block's title: how many are back, how many wait. */
export function foundAgentsLine(agents: FoundAgent[], waitsFor: string | null): string {
  const n = (state: FoundAgent['state']) => agents.filter((a) => a.state === state).length;
  const back = n('back');
  const coming = n('found') + n('waiting') + n('signing');
  const parts: string[] = [];
  if (back) parts.push(`${back} back`);
  if (coming) parts.push(waitsFor ? `${coming} waiting for ${waitsFor}` : `${coming} coming`);
  if (n('out')) parts.push(`${n('out')} taken out`);
  if (n('barred')) parts.push(`${n('barred')} not allowed`);
  if (n('unmatched')) parts.push(`${n('unmatched')} left as found`);
  return parts.join(' · ') || 'none';
}

/** The notices the account key has not looked at yet, the ones that still stand (undone ones ask nothing). */
export function newNotices(notices: AgentNotice[] | undefined): AgentNotice[] {
  return (notices ?? []).filter((n) => n.state === 'in' && !n.seen);
}

/** Home's standing notice for them: one agent by name with its Undo, several counted with a way to see them. */
export function noticeWords(fresh: AgentNotice[], now = Date.now()): { title: string; detail: string; one: AgentNotice | null } | null {
  if (!fresh.length) return null;
  const by = [...new Set(fresh.map((n) => n.by))];
  const when = agoWords(Math.max(...fresh.map((n) => n.at)), now);
  const signed = `Signed in by ${by.length === 1 ? by[0] : `${by.length} of your computers`}${when ? `, ${when}` : ''}.`;
  if (fresh.length === 1) return { title: `@${fresh[0].agent} is back in ${fresh[0].project}`, detail: `${signed} It answers there again.`, one: fresh[0] };
  return { title: `${fresh.length} agents are back in their projects`, detail: `${signed} Each one can be undone.`, one: null };
}
