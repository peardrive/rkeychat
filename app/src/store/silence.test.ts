import { describe, expect, it } from 'vitest';
import type { AgentNotice, FoundAgent } from '../types';
import { agoWords, foundAgentWords, foundAgentsLine, newNotices, noticeWords, silenceWords } from './silence';

const NOW = Date.UTC(2026, 11, 12, 18, 0, 0);
const MIN = 60_000;

describe('why nobody answers, in words, with the one thing to do', () => {
  it('says nothing when the daemon says nothing, and nothing for a reason it does not know', () => {
    expect(silenceWords(null)).toBeNull();
    expect(silenceWords(undefined)).toBeNull();
    expect(silenceWords({ why: 'something-new' } as never)).toBeNull();
  });

  it('a project without an agent offers to add one', () => {
    const w = silenceWords({ why: 'none' }, NOW)!;
    expect(w.title).toBe('No agent in this project');
    expect(w.fix).toEqual({ label: 'Add agent', act: 'add' });
  });

  it('an agent this computer forgot comes back as itself; on another computer there is nothing to press here', () => {
    const here = silenceWords({ why: 'forgotten', agent: 'house-manager', here: true }, NOW)!;
    expect(here.title).toBe('@house-manager is not running');
    expect(here.detail).toMatch(/Its key is still in this project's folder, on this computer/);
    expect(here.fix).toEqual({ label: 'Bring it back', act: 'back' });
    const there = silenceWords({ why: 'forgotten', agent: 'house-manager', here: false, device: 'mac-mini' }, NOW)!;
    expect(there.detail).toMatch(/on mac-mini/);
    expect(there.fix).toBeNull();
  });

  it('a computer that is off: who, where, since when, and no button', () => {
    const w = silenceWords({ why: 'away', agent: 'lessons', device: 'zorin', here: false, seen: NOW - 2 * 24 * 60 * MIN }, NOW)!;
    expect(w.title).toBe('@lessons runs on zorin, which is off');
    expect(w.detail).toMatch(/^Last seen 2 days ago\. /);
    expect(w.fix).toBeNull();
  });

  it('an agent on its way back waits for the account key, and asks nothing', () => {
    const w = silenceWords({ why: 'waiting', agent: 'peardrive', here: true, holder: 'Guy phone' }, NOW)!;
    expect(w.title).toBe('@peardrive is coming back');
    expect(w.detail).toMatch(/once Guy phone has seen this computer/);
    expect(w.fix).toBeNull();
  });

  it('a signed-out service is signed in here, or named where it is', () => {
    expect(silenceWords({ why: 'signed-out', agent: 'pearcast', service: 'Claude', here: true }, NOW)!.fix).toEqual({ label: 'Sign in', act: 'sign-in' });
    const there = silenceWords({ why: 'signed-out', agent: 'pearcast', service: 'Claude', here: false, device: 'mac-mini' }, NOW)!;
    expect(there.title).toBe('Claude is signed out on mac-mini');
    expect(there.fix).toBeNull();
  });

  it('a stopped agent says what it said, once, and starts again here', () => {
    const w = silenceWords({ why: 'stopped', agent: 'peardrive', here: true, error: 'Claude Code process exited with code 1.' }, NOW)!;
    expect(w.title).toBe('@peardrive stopped');
    expect(w.detail).toBe('It said: Claude Code process exited with code 1. Starting it again keeps its place in this conversation.');
    expect(w.fix).toEqual({ label: 'Start again', act: 'start' });
    expect(w.tone).toBe('danger');
    expect(silenceWords({ why: 'stopped', agent: 'peardrive', here: false, device: 'zorin' }, NOW)!.fix).toBeNull();
  });

  it('an agent the account key took out: allowed again on the device with the key, named elsewhere', () => {
    expect(silenceWords({ why: 'out', agent: 'pearcast', here: true }, NOW)!.fix).toEqual({ label: 'Allow again', act: 'allow' });
    const elsewhere = silenceWords({ why: 'out', agent: 'pearcast', here: false, device: 'Guy phone' }, NOW)!;
    expect(elsewhere.detail).toBe('The account key took it out. Only Guy phone lets it in again.');
    expect(elsewhere.fix).toBeNull();
  });
});

describe('how long ago', () => {
  it('reads as a person would say it', () => {
    expect(agoWords(null, NOW)).toBeNull();
    expect(agoWords(NOW - 30_000, NOW)).toBe('a moment ago');
    expect(agoWords(NOW - 12 * MIN, NOW)).toBe('12 minutes ago');
    expect(agoWords(NOW - 60 * MIN, NOW)).toBe('an hour ago');
    expect(agoWords(NOW - 5 * 60 * MIN, NOW)).toBe('5 hours ago');
    expect(agoWords(NOW - 26 * 60 * MIN, NOW)).toBe('yesterday');
  });
});

describe('the agents found on a computer', () => {
  const a = (name: string, state: FoundAgent['state']): FoundAgent => ({ name, folder: `/Users/x/${name}`, project: state === 'unmatched' ? null : name, state });

  it('each one in a word or three', () => {
    expect(foundAgentWords(a('x', 'waiting'), 'Guy phone')).toEqual({ status: 'waits for Guy phone', tone: 'warning' });
    expect(foundAgentWords(a('x', 'signing'), null).status).toBe('signing in');
    expect(foundAgentWords(a('x', 'back'), null)).toEqual({ status: 'back', tone: 'success', done: true });
    expect(foundAgentWords(a('x', 'out'), null).status).toBe('taken out');
    expect(foundAgentWords(a('x', 'barred'), null).status).toBe('not allowed');
    expect(foundAgentWords(a('x', 'unmatched'), null).status).toBe('no project');
  });

  it('the line under the title counts them', () => {
    const all = [a('one', 'waiting'), a('two', 'waiting'), a('three', 'waiting'), a('old', 'unmatched')];
    expect(foundAgentsLine(all, 'Guy phone')).toBe('3 waiting for Guy phone · 1 left as found');
    expect(foundAgentsLine([a('one', 'back'), a('two', 'signing'), a('three', 'out'), a('old', 'unmatched')], null)).toBe('1 back · 1 coming · 1 taken out · 1 left as found');
    expect(foundAgentsLine([], null)).toBe('none');
  });
});

describe('an agent on its way (2026-12-21: "It should be instant")', () => {
  it('starting is said as starting, with nothing to press', () => {
    const w = silenceWords({ why: 'starting', device: 'MacBook Pro 6', here: false, on: true }, NOW)!;
    expect(w.title).toBe('The agent is starting on MacBook Pro 6');
    expect(w.fix).toBeNull();
    expect(silenceWords({ why: 'starting', here: true, on: true }, NOW)!.title).toBe('The agent is starting on this computer');
  });

  it('a computer that is off: it starts when it is on, and another can be added now', () => {
    const w = silenceWords({ why: 'starting', device: 'Mac Mini', here: false, on: false, seen: NOW - 190 * MIN }, NOW)!;
    expect(w.title).toBe('The agent starts when Mac Mini is on');
    expect(w.detail).toMatch(/^Last seen 3 hours ago\. /);
    expect(w.fix).toEqual({ label: 'Add agent', act: 'add' });
  });

  it('a start that failed says why, and offers to add one', () => {
    const w = silenceWords({ why: 'starting', here: true, on: true, error: 'names are lowercase letters, digits, - and _' }, NOW)!;
    expect(w.title).toBe('The agent did not start on this computer');
    expect(w.detail).toBe('It said: names are lowercase letters, digits, - and _. Add one again, here or on another computer.');
    expect(w.tone).toBe('danger');
    expect(w.fix?.act).toBe('add');
  });
});

describe('what the account key is told', () => {
  const n = (agent: string, over: Partial<AgentNotice> = {}): AgentNotice => ({ id: agent, agent, project: agent, by: 'MacBook Pro 6', at: NOW - 2 * MIN, state: 'in', ...over });

  it('only what still stands and was not looked at is new', () => {
    expect(newNotices(undefined)).toEqual([]);
    expect(newNotices([n('a'), n('b', { seen: true }), n('c', { state: 'out' })]).map((x) => x.agent)).toEqual(['a']);
  });

  it('one agent is named, with its own undo; several are counted', () => {
    expect(noticeWords([], NOW)).toBeNull();
    const one = noticeWords([n('peardrive', { project: 'PearDrive' })], NOW)!;
    expect(one.title).toBe('@peardrive is back in PearDrive');
    expect(one.detail).toBe('Signed in by MacBook Pro 6, 2 minutes ago. It answers there again.');
    expect(one.one?.id).toBe('peardrive');
    const three = noticeWords([n('a'), n('b'), n('c', { by: 'mac-mini' })], NOW)!;
    expect(three.title).toBe('3 agents are back in their projects');
    expect(three.detail).toMatch(/^Signed in by 2 of your computers, /);
    expect(three.one).toBeNull();
  });
});
