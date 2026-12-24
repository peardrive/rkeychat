import { describe, expect, it } from 'vitest';
import type { Rec } from '../types';
import { mergeThread, toChatMessage } from './mapping';

const rec: Rec = { id: 'm1', kind: 'msg', ts: 1700000000000, name: 'rkeychat', human: false, text: 'Done.', conv: 'main', re: [] };

describe('toChatMessage', () => {
  it('maps a daemon message to a ChatMessage, agents from !human', () => {
    const m = toChatMessage(rec);
    expect(m).toMatchObject({ id: 'm1', ts: rec.ts, text: 'Done.', author: { id: 'rkeychat', name: 'rkeychat', agent: true } });
    expect(m.re).toBeUndefined();
    expect(m.system).toBeUndefined();
    expect(toChatMessage({ ...rec, name: 'guy', human: true }).author.agent).toBe(false);
  });

  it('carries replies, pending and redaction', () => {
    expect(toChatMessage({ ...rec, re: ['m0'] }).re).toEqual(['m0']);
    expect(toChatMessage({ ...rec, pending: true }).pending).toBe(true);
    expect(toChatMessage({ ...rec, redacted: { by: 'guy', ts: 1 }, text: '' }).redacted).toBe(true);
  });

  it('never hands Markdown an undefined text', () => {
    expect(toChatMessage({ ...rec, text: undefined as unknown as string }).text).toBe('');
    expect(toChatMessage({ ...rec, kind: 'activity', text: undefined as unknown as string }).text).toBe('rkeychat: ');
  });

  it('turns activity into a system line "name: text"', () => {
    const m = toChatMessage({ ...rec, kind: 'activity', text: 'reading src/index.ts' });
    expect(m.system).toBe(true);
    expect(m.text).toBe('rkeychat: reading src/index.ts');
    expect(m.reactions).toBeUndefined();
  });

  it('folds the room reactions map into counts with mine', () => {
    const m = toChatMessage(rec, { me: 'guy', reactions: { m1: { '👍': ['guy', 'jeffrey'], '🎉': [] } } });
    expect(m.reactions).toEqual([{ emoji: '👍', count: 2, mine: true }]);
    expect(toChatMessage(rec, { me: 'guy', reactions: {} }).reactions).toBeUndefined();
  });

  it('maps attachments: a shared file by its hash and name in the room, a voice memo as a blob', () => {
    const m = toChatMessage({ ...rec, att: [{ hash: 'abc'.padEnd(64, '0'), kind: 'file', name: 'shot.png', mime: 'image/png', size: 1234, w: 640, h: 480 }, { hash: 'def', mime: 'audio/webm', size: 9, ms: 4000 }] }, { topic: 't1' });
    expect(m.attachments).toEqual([
      { id: 'abc'.padEnd(64, '0'), name: 'shot.png', size: 1234, kind: 'image', mime: 'image/png', url: '/api/file/abc0000000000000/shot.png?room=t1', thumbnail: '/api/file/abc0000000000000/shot.png?room=t1', width: 640, height: 480 },
      { id: 'def', name: 'Voice memo', size: 9, kind: 'audio', mime: 'audio/webm', url: '/api/blob/def?room=t1&mime=audio%2Fwebm', thumbnail: undefined, width: undefined, height: undefined },
    ]);
    expect(toChatMessage({ ...rec, att: [{ hash: 'x'.repeat(64), kind: 'file', name: 'a b.pdf', mime: 'application/pdf', size: 1 }] }).attachments?.[0]).toMatchObject({ kind: undefined, url: '/api/file/xxxxxxxxxxxxxxxx/a%20b.pdf' });
  });
});

describe('mergeThread', () => {
  it('interleaves activity by time and keeps pending sends last', () => {
    const msgs: Rec[] = [{ ...rec, id: 'a', ts: 10 }, { ...rec, id: 'p', ts: 5, pending: true }];
    const acts: Rec[] = [{ ...rec, id: 'x', kind: 'activity', ts: 7 }, { ...rec, id: 'a', kind: 'activity', ts: 10 }];
    expect(mergeThread(msgs, acts).map((r) => r.id)).toEqual(['x', 'a', 'p']);
    expect(mergeThread(msgs, [])).toBe(msgs);
  });
});

describe('collapseActivity', () => {
  it('each run of steps is one line that counts them and opens to each (2026-12-08: one line, always)', async () => {
    const { collapseActivity } = await import('./mapping');
    const a = (id: string, ts: number): Rec => ({ ...rec, id, kind: 'activity', ts, text: `step ${id}` });
    const m = (id: string, ts: number): Rec => ({ ...rec, id, ts });
    const out = collapseActivity([a('1', 1), a('2', 2), a('3', 3), m('x', 4), a('4', 5), m('y', 6)]);
    expect(out.map((r) => r.id)).toEqual(['1~fold', 'x', '4~fold', 'y']);
    expect(out[0].text).toBe('3 steps');
    expect(out[0].fold?.items?.map((i) => i.text)).toEqual(['step 1', 'step 2', 'step 3']);
    expect(out[2].text).toBe('1 step');
  });
});

describe('the quiet thread (2026-11-23 memo)', () => {
  const NOW = 1_000_000;
  const a = (id: string, ts: number): Rec => ({ ...rec, id, kind: 'activity', ts, text: `step ${id}` });
  const m = (id: string, ts: number): Rec => ({ ...rec, id, ts, name: 'guy', human: true });
  const ask = (id: string, ts: number, what = `cmd ${id}`): Rec => ({ ...rec, id, kind: 'ask', ts, text: '', tool: 'Bash', what, input: what, expires: NOW + 60_000 });
  const ans = (id: string, ask: string, ts: number, choice = 'allow_once'): Rec => ({ ...rec, id, kind: 'control', action: 'answer', ts, name: 'guy', human: true, text: '', ask, choice });
  const seat = (id: string, ts: number, applied: boolean): Rec => ({ ...rec, id, kind: 'control', action: 'seat', ts, name: 'guy', human: true, text: '', agent: 'rkeychat', seat: applied ? { permissionMode: 'acceptEdits', applied: true } : { permissionMode: 'acceptEdits' } } as Rec);

  it('a seat\'s settings and the answers to asks are not lines of the thread', async () => {
    const { inThread } = await import('./mapping');
    expect(inThread(seat('s1', 1, false))).toBe(false);
    expect(inThread(seat('s2', 2, true))).toBe(false);
    // but its arrival is: the one small line "@rkeychat joined · Auto"
    const came = seat('s3', 2, true);
    expect(inThread({ ...came, seat: { ...came.seat, arrived: true } })).toBe(true);
    expect(inThread(ans('n1', 'q1', 3))).toBe(false);
    expect(inThread(ask('q1', 4))).toBe(true);
    expect(inThread(m('x', 5))).toBe(true);
    expect(inThread({ ...rec, kind: 'control', action: 'auto', auto: { minutes: 60, turns: null } } as Rec)).toBe(true); // the room's cap is a person's act, said once
  });

  it('pairs each ask with its first answer', async () => {
    const { pairAsks } = await import('./mapping');
    const asks = pairAsks([ask('q1', 1), ans('n1', 'q1', 2, 'allow_always'), ans('n2', 'q1', 3, 'reject_once'), ask('q2', 4)]);
    expect(asks.get('q1')?.answer).toMatchObject({ choice: 'allow_always', by: 'guy' });
    expect(asks.get('q2')?.answer).toBeNull();
  });

  it('everything between two messages is ONE line: steps, answered asks, settings; an open ask stands; the tail says what the agent is doing (2026-12-08)', async () => {
    const { collapseActivity, inThread, pairAsks } = await import('./mapping');
    const items: Rec[] = [m('g1', 1), ask('q1', 2), ans('n1', 'q1', 3), a('s1', 4), a('s2', 5), ask('q2', 6), ans('n2', 'q2', 7), a('s3', 8), m('b1', 9), ask('q3', 10), ans('n3', 'q3', 11), a('s4', 12), ask('q4', 13)];
    const asks = pairAsks(items);
    const out = collapseActivity(items.filter(inThread), asks, NOW);
    expect(out.map((r) => r.id)).toEqual(['g1', 'q1~fold', 'b1', 'q3~fold', 'q4']);
    expect(out[1]).toMatchObject({ kind: 'fold', name: 'rkeychat', text: '3 steps · 2 permissions, all allowed' });
    expect(out[1].fold?.items?.map((x) => x.kind)).toEqual(['ask', 'step', 'step', 'ask', 'step']);
    expect(out[1].fold?.live).toBeNull();
    // the tail: the answered ask and the live step are one line, which says what the agent is doing now
    expect(out[3]).toMatchObject({ kind: 'fold', text: '1 step · 1 permission, all allowed' });
    expect(out[3].fold?.live).toBe('step s4');
    expect(out[4].kind).toBe('ask');
  });

  it('ten allows and their steps are one line, never ten', async () => {
    const { collapseActivity, inThread, pairAsks } = await import('./mapping');
    const items: Rec[] = [m('g1', 0)];
    for (let i = 1; i <= 10; i++) items.push(ask(`q${i}`, i * 3), ans(`n${i}`, `q${i}`, i * 3 + 1), a(`s${i}`, i * 3 + 2));
    items.push(m('b1', 100));
    const out = collapseActivity(items.filter(inThread), pairAsks(items), NOW);
    expect(out.map((r) => r.id)).toEqual(['g1', 'q1~fold', 'b1']);
    expect(out[1].text).toBe('10 steps · 10 permissions, all allowed');
    expect(out[1].fold?.items).toHaveLength(20);
  });

  it('a refused ask and a lapsed one are counted; steps alone are one line too', async () => {
    const { collapseActivity, pairAsks } = await import('./mapping');
    const lapsed: Rec = { ...ask('q0', 1), expires: NOW - 1 };
    const items: Rec[] = [m('g1', 0), lapsed, a('s1', 2), ask('q1', 3), ans('n1', 'q1', 4, 'reject_once'), m('b1', 5), a('s2', 6), a('s3', 7), m('b2', 8)];
    const asks = pairAsks(items);
    const out = collapseActivity(items.filter((r) => r.kind !== 'control'), asks, NOW);
    expect(out.map((r) => r.id)).toEqual(['g1', 'q0~fold', 'b1', 's2~fold', 'b2']);
    expect(out[1].text).toBe('1 step · 2 permissions, 1 refused, 1 lapsed');
    expect(out[3].text).toBe('2 steps');
  });
});
