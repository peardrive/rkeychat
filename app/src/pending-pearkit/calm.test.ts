import { describe, expect, it } from 'vitest';
import type { PairedAsk } from '../store/mapping';
import type { Rec } from '../types';
import { awayWords, calmThread, doingWords, heldWords, phraseOf, roomChange, stepParts, tookWords, whenWords, workWords } from './calm';

const T = 1_800_000_000_000;
const rec = (over: Partial<Rec>): Rec => ({ id: Math.random().toString(36).slice(2), kind: 'msg', ts: T, name: 'guy', human: true, text: '', conv: 'main', ...over }) as Rec;
const step = (name: string, text: string, ts = T): Rec => rec({ kind: 'activity', name, human: false, text, ts });
const ask = (id: string, over: Partial<Rec> = {}): Rec => rec({ id, kind: 'ask', name: 'claude', human: false, tool: 'Bash', what: 'npm test', expires: T + 600_000, ...over });

describe('calmThread', () => {
  it('shows the question and the answer, and keeps the steps behind the answer', () => {
    const answer = rec({ id: 'a1', name: 'claude', human: false, text: 'Done.', ts: T + 50_000 });
    const t = calmThread([rec({ id: 'q1', text: 'Why?' }), step('claude', 'woken by guy', T + 1000), step('claude', 'got a turn', T + 1500), step('claude', 'Read: a.log', T + 3000), step('claude', 'Bash: npm test', T + 9000), step('claude', 'answered', T + 49_000), answer], new Map(), { now: T });
    expect(t.shown.map((r) => r.id)).toEqual(['q1', 'a1']);
    expect(t.steps.get('a1')!.map((s) => s.text)).toEqual(['Read: a.log', 'Bash: npm test']);
    expect(t.live.size).toBe(0);
    expect(t.open).toEqual([]);
  });

  it('gives each answer only its own agent steps', () => {
    const a = rec({ id: 'a', name: 'claude', human: false, text: 'one' });
    const b = rec({ id: 'b', name: 'hermes', human: false, text: 'two' });
    const t = calmThread([step('claude', 'Read: x'), step('hermes', 'Bash: ls'), a, b]);
    expect(t.steps.get('a')!.map((s) => s.text)).toEqual(['Read: x']);
    expect(t.steps.get('b')!.map((s) => s.text)).toEqual(['Bash: ls']);
  });

  it('says what an agent still at work is doing, and nothing for the wake-up alone', () => {
    const t = calmThread([rec({ text: 'Go' }), step('claude', 'woken by guy'), step('claude', 'Read: a'), step('claude', 'Bash: npm test'), step('hermes', 'woken by guy')]);
    expect(t.live.get('claude')).toBe('Bash: npm test');
    expect(t.live.has('hermes')).toBe(false);
    expect(t.shown).toHaveLength(1);
  });

  it('shows a waiting permission as a card in the conversation, and keeps it for the line ("Waiting for you")', () => {
    const a = ask('k1');
    const t = calmThread([a], new Map(), { now: T });
    expect(t.open.map((r) => r.id)).toEqual(['k1']);
    expect(t.shown.map((r) => r.id)).toEqual(['k1']);
  });

  it('puts a settled or lapsed permission among the steps of the answer', () => {
    const a = ask('k1', { ts: T + 1000 });
    const late = ask('k2', { ts: T + 2000, expires: T - 1 });
    const asks = new Map<string, PairedAsk>([['k1', { rec: a, answer: { choice: 'allow_once', by: 'guy', ts: T + 3000 } }]]);
    const answer = rec({ id: 'a1', name: 'claude', human: false, text: 'Done.' });
    const t = calmThread([a, late, answer], asks, { now: T });
    expect(t.open).toEqual([]);
    expect(t.shown.map((r) => r.id)).toEqual(['a1']);
    expect(t.steps.get('a1')!.map((s) => [s.kind, s.status, s.by])).toEqual([
      ['ask', 'allowed', 'guy'],
      ['ask', 'lapsed', null],
    ]);
  });

  it('keeps one line for a change in the project and none for the rest', () => {
    const items = [
      rec({ id: 'p', kind: 'control', action: 'pause', name: 'guy', agent: 'hermes' }),
      rec({ id: 'g', kind: 'control', action: 'grant', name: 'guy' }),
      rec({ id: 's', kind: 'control', action: 'seat', name: 'guy', agent: 'claude' }),
      rec({ id: 'n', kind: 'control', action: 'answer', name: 'guy', ask: 'k1', choice: 'allow_once' }),
      rec({ id: 'd', kind: 'control', action: 'dismiss', name: 'jeffrey', agent: 'rkeychat' }),
    ];
    const t = calmThread(items, new Map(), { me: 'guy' });
    expect(t.shown.map((r) => r.id)).toEqual(['p', 'd']);
    expect(t.notes.get('p')).toBe('You paused @hermes');
    expect(t.notes.get('d')).toBe('jeffrey dismissed @rkeychat');
  });
});

describe('roomChange', () => {
  it('names who did what, "You" for this person', () => {
    const c = (action: string, name = 'guy', agent?: string) => rec({ kind: 'control', action, name, ...(agent ? { agent } : {}) });
    expect(roomChange(c('admit', 'guy', 'claude'), 'guy')).toBe('You brought in @claude');
    expect(roomChange(c('resume', 'jeffrey', 'claude'), 'guy')).toBe('jeffrey resumed @claude');
    expect(roomChange(c('pause'), 'guy')).toBe('You paused the agents');
    expect(roomChange(c('rename'), null)).toBe('guy renamed the project');
    expect(roomChange(c('rounds'))).toBeNull();
    expect(roomChange(rec({ text: 'pause' }))).toBeNull();
  });

  it('an agent that arrives: its name and its mode, and no line for any other word on a seat', () => {
    const seat = (s: Rec['seat']) => rec({ kind: 'control', action: 'seat', name: 'guy', agent: 'claude', seat: s });
    expect(roomChange(seat({ applied: true, arrived: true, permissionMode: 'auto' }), 'guy')).toBe('@claude joined · Auto');
    expect(roomChange(seat({ applied: true, arrived: true, permissionMode: 'acceptEdits' }))).toBe('@claude joined · Edits');
    expect(roomChange(seat({ applied: true, arrived: true, permissionMode: 'default' }))).toBe('@claude joined · Ask');
    expect(roomChange(seat({ applied: true, arrived: true }))).toBe('@claude joined');
    expect(roomChange(seat({ applied: true, permissionMode: 'auto' }))).toBeNull();
    expect(roomChange(seat({ permissionMode: 'plan' }))).toBeNull();
    const t = calmThread([seat({ applied: true, permissionMode: 'auto' }), { ...seat({ applied: true, arrived: true, permissionMode: 'auto' }), id: 'a' }], new Map(), { me: 'guy' });
    expect(t.shown.map((r) => r.id)).toEqual(['a']);
    expect(t.notes.get('a')).toBe('@claude joined · Auto');
  });
});

describe('phraseOf', () => {
  it('says what the agent is doing in the fewest words', () => {
    expect(phraseOf(undefined)).toBe('Thinking');
    expect(phraseOf('started')).toBe('Thinking');
    expect(phraseOf('WebFetch: https://docs.pears.com/')).toBe('Browsing the web');
    expect(phraseOf('Bash: npm test')).toBe('Running tests');
    expect(phraseOf('Bash: npm run app:build')).toBe('Building');
    expect(phraseOf('Bash: du -sh dist')).toBe('Running a command');
    expect(phraseOf('allowed Bash: pod install')).toBe('Running a command');
    expect(phraseOf('Read: src/index.ts')).toBe('Reading');
    expect(phraseOf('reading src/index.ts')).toBe('Reading');
    expect(phraseOf('Edit: ios/Podfile')).toBe('Writing');
    expect(phraseOf('TodoWrite: 3 items')).toBe('Planning');
    expect(phraseOf('Task: look around')).toBe('Working');
    expect(phraseOf('asks for Bash')).toBe('Waiting for you');
  });
  it('names the agent and what it does, for the last line of the conversation', () => {
    expect(doingWords('claude', undefined)).toBe('@claude is thinking');
    expect(doingWords('claude', 'WebSearch: pears')).toBe('@claude is searching');
    expect(doingWords('claude', 'Edit: a.ts')).toBe('@claude is programming');
    expect(doingWords('claude', 'Bash: npm run app:build')).toBe('@claude is building');
    expect(doingWords('claude', 'Task: look')).toBe('@claude is working');
  });
  it('never more than three words', () => {
    for (const s of ['', 'Bash: npm test', 'WebSearch: pears', 'Edit: a', 'x', 'Glob: **/*.ts']) expect(phraseOf(s).split(' ').length).toBeLessThanOrEqual(3);
  });
});

describe('the words of the held message', () => {
  const steps = [
    { id: '1', ts: T, kind: 'step' as const, text: 'Read: a.log' },
    { id: '2', ts: T + 12_000, kind: 'ask' as const, text: 'Bash: pod install', status: 'allowed' as const, by: 'guy' },
    { id: '3', ts: T + 200_000, kind: 'step' as const, text: 'hello there' },
  ];
  it('how long the work took', () => {
    expect(tookWords([], T)).toBe('');
    expect(tookWords(steps, T + 48_000)).toBe('48 s');
    expect(tookWords(steps, T + 200_000)).toBe('3 min');
  });
  it('one step, split for its line', () => {
    expect(stepParts(steps[0]!, T)).toEqual({ at: '+0s', tool: 'Read', what: 'a.log' });
    expect(stepParts(steps[1]!, T)).toEqual({ at: '+12s', tool: 'Asked', what: 'Bash: pod install (allowed by guy)' });
    expect(stepParts(steps[2]!, T)).toEqual({ at: '+3m', tool: 'Step', what: 'hello there' });
  });
  it('when it was posted', () => {
    const noon = new Date(2026, 11, 19, 12, 0).getTime();
    expect(whenWords(noon - 3_600_000, noon)).toMatch(/^Today /);
    expect(whenWords(noon - 86_400_000, noon)).toMatch(/^Yesterday /);
    expect(whenWords(noon - 30 * 86_400_000, noon)).toMatch(/, /);
  });
  it('the first line of the list: when, and how long the agent worked', () => {
    const noon = new Date(2026, 11, 20, 12, 0).getTime();
    expect(heldWords(noon - 3_600_000, [], noon)).toMatch(/^Today [^·]+$/);
    const work = [{ id: '1', ts: noon - 3_616_000, kind: 'step' as const, text: 'Read: a.log' }];
    expect(heldWords(noon - 3_600_000, work, noon)).toMatch(/^Today .+ · worked 16 s$/);
  });
  it('the head of the steps on the Details page', () => {
    expect(workWords([], T)).toBe('');
    expect(workWords([steps[0]!], T + 16_000)).toBe('Thought for 16 s · 1 step');
    expect(workWords(steps, T + 200_000)).toBe('Thought for 3 min · 3 steps');
  });
});

describe('the line on the field', () => {
  it('why nobody answers, in a few words', () => {
    expect(awayWords(null)).toBeNull();
    expect(awayWords({ why: 'away', device: 'Mac Mini', here: false })).toBe('Away · Mac Mini is off');
    expect(awayWords({ why: 'away' })).toBe('Away');
    expect(awayWords({ why: 'none' })).toBe('No agent here');
    expect(awayWords({ why: 'starting', device: 'MacBook Pro 6', here: false, on: true })).toBe('Starting on MacBook Pro 6');
    expect(awayWords({ why: 'starting', here: true, on: true })).toBe('Starting on this computer');
    expect(awayWords({ why: 'starting', device: 'Mac Mini', here: false, on: false })).toBe('Starts when Mac Mini is on');
    expect(awayWords({ why: 'starting', here: true, on: true, error: 'names are lowercase letters' })).toBe('The agent did not start');
    expect(awayWords({ why: 'signed-out', device: 'studio', here: true })).toBe('Signed out');
    expect(awayWords({ why: 'out' })).toBe('Not answering');
  });
});
