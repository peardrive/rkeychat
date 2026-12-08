import { describe, expect, it } from 'vitest';
import type { Participant, RoomSummary } from '../types';
import { inOrg, peersOf } from './peers';

const room = (topic: string, name: string, org?: string) => ({ topic, name, app: org ? { org } : {} }) as unknown as RoomSummary;
const part = (name: string, extra: Partial<Participant> = {}): Participant => ({ name, role: 'human', ...extra });

describe('Peers (2026-12-08)', () => {
  const rooms = [room('a', 'PearDrive', 'Anjou'), room('b', 'pearcast', 'Anjou'), room('c', 'Family')];
  const parts = {
    a: [part('guy'), part('jeffrey'), part('rkeychat', { role: 'agent', online: true })],
    b: [part('jeffrey'), part('gone', { status: 'removed' })],
    c: [part('mum', { online: true })],
  };
  const peers = peersOf(rooms, parts, { local: [], known: [{ name: 'kimi', role: 'agent' }] }, 'guy');
  it('everyone but me, online first, with their organizations and projects; the removed left out', () => {
    expect(peers.map((p) => p.name)).toEqual(['mum', 'rkeychat', 'jeffrey', 'kimi']);
    expect(peers.find((p) => p.name === 'jeffrey')).toMatchObject({ orgs: ['Anjou'], projects: ['PearDrive', 'pearcast'], online: false });
    expect(peers.find((p) => p.name === 'kimi')).toMatchObject({ agent: true, orgs: [], projects: [] });
  });
  it('who is in an organization', () => {
    expect(inOrg(peers, 'Anjou').map((p) => p.name)).toEqual(['rkeychat', 'jeffrey']);
  });
});
