import { describe, expect, it } from 'vitest';
import { agentOptions, defaultAgent, defaultHome, deviceChoices, nameTaken, orgProjects, peopleOptions, agentNameFor, deviceAgentName, seatName } from './newProject';
import type { Device, Provider, RoomSummary } from '../types';

const room = (name: string, org: string | null, home: { device: string; name: string } | null, extra: Partial<RoomSummary> = {}): RoomSummary =>
  ({ name, topic: `t-${name}`, owner: true, admitted: true, folder: home ? null : '/p', app: { app: 'rkeychat', role: 'project', name, home, org }, convs: [], ...extra }) as RoomSummary;

const MBP = { device: 'mbp', name: 'MacBook Pro' };
const rooms = [room('PearDrive design', 'Anjou', MBP), room('rKeyChat', 'Anjou', MBP), room('Read 952', 'Bitcoin Audible', null), room('Notes', null, null), room('A chat', 'Anjou', null, { app: { app: 'rkeychat', role: 'chat', name: 'A chat', org: 'Anjou' } as never })];
const devices: Device[] = [
  { ref: 'phone', name: 'Guy’s iPhone', online: true, here: true, canHost: false },
  { ref: 'mbp', name: 'MacBook Pro', online: false, here: false },
  { ref: 'mini', name: 'Mac mini', online: true, here: false },
];

describe('new project: the organization it goes in', () => {
  it('lists that organization’s projects only, not its chats; null is the ones with none', () => {
    expect(orgProjects(rooms, 'Anjou').map((r) => r.name)).toEqual(['PearDrive design', 'rKeyChat']);
    expect(orgProjects(rooms, null).map((r) => r.name)).toEqual(['Notes']);
  });
  it('catches a name already used there, in any case and spacing, and only there', () => {
    expect(nameTaken(rooms, 'Bitcoin Audible', '  read   952 ')?.name).toBe('Read 952');
    expect(nameTaken(rooms, 'Bitcoin Audible', 'Read 953')).toBeNull();
    expect(nameTaken(rooms, 'Anjou', 'Read 952')).toBeNull();
  });
});

describe('new project: its home base', () => {
  it('offers a phone only when it can hold a folder, and draws each device by its kind', () => {
    expect(deviceChoices(devices, false).map((d) => d.key)).toEqual(['mbp', 'mini']);
    const all = deviceChoices(devices, true);
    expect(all.map((d) => [d.key, d.kind, d.here])).toEqual([['phone', 'phone', true], ['mbp', 'laptop', false], ['mini', 'desktop', false]]);
  });
  it('starts on the device the organization’s projects live on, even when it is offline', () => {
    expect(defaultHome(rooms, 'Anjou', deviceChoices(devices, false), 'phone')).toBe('mbp');
  });
  it('else this device when it can hold one, else the first computer online', () => {
    expect(defaultHome(rooms, 'Nobody', deviceChoices(devices, true), 'phone')).toBe('phone');
    expect(defaultHome(rooms, 'Nobody', deviceChoices(devices, false), 'phone')).toBe('mini');
  });
});

describe('new project: its peers', () => {
  const providers: Provider[] = [
    { name: 'ppq', baseUrl: null, hasToken: true, label: 'PPQ', ready: true },
    { name: 'mine', baseUrl: null, hasToken: false, ready: false },
  ];
  const here = { key: 'mac', name: 'This Mac', kind: 'desktop' as const, online: true, here: true };
  const far = { key: 'mbp', name: 'MacBook Pro', kind: 'laptop' as const, online: false, here: false };
  it('here: the Claude login on this device and every ready provider, from any device', () => {
    const a = agentOptions({ home: here, claude: true, providers });
    expect(a.map((x) => [x.key, x.where, x.state, x.provider])).toEqual([['claude', 'This Mac', 'online', null], ['p:ppq', 'any device', 'online', 'ppq']]);
    expect(defaultAgent(a, 'ppq')).toBe('p:ppq');
    expect(defaultAgent(a, 'claude')).toBe('claude');
  });
  it('on another device: its own agent, offline while it is', () => {
    expect(agentOptions({ home: far, claude: true, providers })).toEqual([{ key: 'home', name: 'Claude', where: 'MacBook Pro', state: 'offline', provider: null }]);
  });
  it('people are the persons from other projects, never their agents', () => {
    expect(peopleOptions([{ name: 'kimi', role: 'agent' }, { name: 'jeffrey', role: 'human' }, { name: 'amir', role: 'human' }]).map((p) => p.name)).toEqual(['amir', 'jeffrey']);
  });
});

describe('an agent added to one project is named after it', () => {
  it('the project\'s name in small letters, with a number when that name is taken there', () => {
    expect(agentNameFor('House Manager', [])).toBe('house-manager');
    expect(agentNameFor('  Read 953! ', ['guy'])).toBe('read-953');
    expect(agentNameFor('PearDrive', ['guy', 'peardrive'])).toBe('peardrive-2');
    expect(agentNameFor('PearDrive', ['peardrive', 'peardrive-2'])).toBe('peardrive-3');
    expect(agentNameFor('…', [])).toBe('agent');
  });

  it('never longer than a name may be (2026-12-21: the long name the computer refused)', () => {
    const long = 'GT - “Most Crypto Tokens Were Noise and Speculation”';
    const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;
    const one = agentNameFor(long, []);
    expect(one).toBe('gt-most-crypto-tokens-were-noise');
    expect(one).toMatch(NAME);
    const two = agentNameFor(long, [one]);
    expect(two).toBe('gt-most-crypto-tokens-were-noi-2');
    expect(two).toMatch(NAME);
    expect(deviceAgentName('MacBook Pro 6', long, [])).toMatch(NAME);
    expect(deviceAgentName('MacBook Pro 6', long, [deviceAgentName('MacBook Pro 6', long, [])])).toMatch(/-2$/);
    expect(seatName('House Manager')).toBe('house-manager');
    expect(seatName('日本語')).toBe('');
  });
});

describe('an agent is named after its device and its project', () => {
  it('the first word of the device, then the project, then a number', () => {
    expect(deviceAgentName('MacBook Pro 6', 'MovieRoom', [])).toBe('macbook-movieroom');
    expect(deviceAgentName("Guy's Mac mini", 'House Manager', [])).toBe('mac-house-manager');
    expect(deviceAgentName('MacBook Pro', 'MovieRoom', ['macbook-movieroom'])).toBe('macbook-movieroom-2');
    expect(deviceAgentName(null, 'Read 953', [])).toBe('read-953');
    expect(deviceAgentName('mac', 'Mac Tools', [])).toBe('mac-tools');
  });
});
