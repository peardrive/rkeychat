import { describe, expect, it } from 'vitest';
import { PERMISSION_MODES, autoLeft, autoWords, isCustomModel, modeNote, modelName, permissionModeHint, permissionModeOf, providerOptions, runLine } from './seatSettings';

describe('the bot\'s settings as the profile reads them', () => {
  it('offers the four modes and never bypass; the default mode is Edits', () => {
    expect(PERMISSION_MODES.map((m) => m.value)).toEqual(['default', 'acceptEdits', 'plan', 'auto']);
    expect(PERMISSION_MODES.some((m) => /bypass/i.test(m.value) || /bypass/i.test(m.label))).toBe(false);
    expect(permissionModeHint(undefined)).toMatch(/inside its folder/);
    expect(permissionModeHint('default')).toMatch(/before every change/);
  });

  it('names the model: a chip by its name, a typed id as itself, none as Default', () => {
    expect(modelName('claude-opus-5-5')).toBe('Opus 5.5');
    expect(modelName('claude-fable-5-1')).toBe('Fable 5.1');
    expect(modelName('qwen-3-coder')).toBe('qwen-3-coder');
    expect(modelName(null)).toBe('Default');
    expect(isCustomModel('qwen-3-coder')).toBe(true);
    expect(isCustomModel('claude-opus-5-5')).toBe(false);
    expect(isCustomModel(null)).toBe(false);
  });

  it('the provider control starts with the login and marks a provider that has no key yet', () => {
    expect(providerOptions([])).toEqual([{ value: 'claude', label: 'Claude login' }]);
    expect(providerOptions([{ name: 'ppq', hasToken: true }, { name: 'router', hasToken: false }])).toEqual([
      { value: 'claude', label: 'Claude login' },
      { value: 'ppq', label: 'ppq' },
      { value: 'router', label: 'router (no key)' },
    ]);
  });

  it('the one-line summary under the bot\'s name', () => {
    expect(runLine({ permissionMode: 'acceptEdits', model: null, provider: null })).toBe('Edits · Default · Claude login');
    expect(runLine({ permissionMode: 'default', model: 'claude-opus-5-5', provider: 'ppq' })).toBe('Ask · Opus 5.5 · via ppq');
    expect(runLine({})).toBe('Edits · Default · Claude login');
    expect(runLine(null)).toBe('');
  });
});

describe('Auto with a grant', () => {
  it('words for a grant or a cap, and the line under the name', () => {
    expect(autoWords({ minutes: 30, turns: 5 })).toBe('30 min, 5 turns');
    expect(autoWords({ minutes: null, turns: 1 })).toBe('1 turn');
    expect(autoWords(null)).toBe('');
    expect(runLine({ permissionMode: 'auto', auto: { minutes: null, turns: 5 }, model: null, provider: null })).toBe('Auto (5 turns) · Default · Claude login');
    expect(runLine({ permissionMode: 'auto', auto: null, model: null, provider: null })).toBe('Auto · Default · Claude login');
  });

  it('where the grant stands: the tighter of the seat\'s own limit and the room\'s cap', () => {
    const now = 10_000_000;
    const grant = { since: now - 10 * 60_000, minutes: 30, turns: 5, used: 2 };
    expect(autoLeft(grant, null, now)).toBe('20 min left · 3 turns left');
    expect(autoLeft(grant, { minutes: 15, turns: null }, now)).toBe('5 min left · 3 turns left');
    expect(autoLeft(grant, { minutes: null, turns: 2 }, now)).toBe('over');
    expect(autoLeft(grant, null, now + 25 * 60_000)).toBe('over');
    expect(autoLeft({ since: now, minutes: null, turns: null }, null, now)).toBe('no limit');
    expect(autoLeft(null, { minutes: 10, turns: null }, now)).toBe('10 min left');
  });
});

describe('the mode pill on the agent\'s profile (Guy, 2026-12-21)', () => {
  it('every mode has a name, a few words and a solid icon', () => {
    expect(PERMISSION_MODES.map((m) => m.label)).toEqual(['Ask', 'Edits', 'Plan', 'Auto']);
    for (const m of PERMISSION_MODES) {
      expect(m.short.length).toBeGreaterThan(0);
      expect(m.short.length).toBeLessThanOrEqual(40);
      expect(m.icon).toMatch(/-solid$/);
    }
  });

  it('a seat that never said its mode is in Edits', () => {
    expect(permissionModeOf(undefined).label).toBe('Edits');
    expect(permissionModeOf(null).label).toBe('Edits');
    expect(permissionModeOf('auto').label).toBe('Auto');
  });

  it('the line under the pill says what the mode means', () => {
    expect(modeNote({ mode: 'default' })).toBe('Asks before every change');
    expect(modeNote({ mode: 'auto', left: 'no limit' })).toBe('Works without asking');
    expect(modeNote({ mode: 'auto', left: '23 min left · 3 turns left' })).toBe('Works without asking: 23 min left · 3 turns left');
    expect(modeNote({ mode: 'auto', left: 'over' })).toBe('Its time in Auto is over');
  });

  it('a pick is said at once, and where it waits when another device runs the agent', () => {
    expect(modeNote({ mode: 'default', asked: 'auto' })).toBe('Works without asking');
    expect(modeNote({ mode: 'default', asked: 'auto', remote: true, online: true, device: 'Mac Mini' })).toBe('Sent to Mac Mini');
    expect(modeNote({ mode: 'default', asked: 'auto', remote: true, online: false, device: 'Mac Mini' })).toBe('Changes when Mac Mini is on');
    expect(modeNote({ mode: 'auto', asked: 'auto', remote: true, online: false, device: 'Mac Mini' })).toBe('Works without asking');
  });

  it('someone who may not change it is told so', () => {
    expect(modeNote({ mode: 'plan', mayChange: false })).toBe('Only reads and plans. Only the owner changes it.');
  });

  it('the line under the name leaves the mode to the pill', () => {
    expect(runLine({ permissionMode: 'auto', model: 'claude-opus-5-5', provider: null }, { mode: false })).toBe('Opus 5.5 · Claude login');
  });
});
