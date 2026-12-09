import { describe, expect, it } from 'vitest';
import { addDeviceLine, askTitle, deviceCodeLine, deviceCodeOver, keyStart, looksLikeCode } from './deviceCode';

describe("a device's sign-in code, in words", () => {
  const now = 1_000_000;
  it('shows the start of a key the way both screens do', () => {
    expect(keyStart('ed25519:4665a6ec194a77aa00')).toBe('4665a6ec194a…');
    expect(keyStart(null)).toBe('');
  });
  it('only a pearcore link is a code', () => {
    expect(looksLikeCode(' pearcore://abc ')).toBe(true);
    expect(looksLikeCode('https://example.com')).toBe(false);
    expect(looksLikeCode('zorin')).toBe(false);
  });
  it('waits, with the time it has left', () => {
    expect(deviceCodeLine({ status: 'waiting', expires: now + 60 * 60_000 }, now)).toBe('Waiting for a device of your account to scan it. Good once, for an hour.');
    expect(deviceCodeLine({ status: 'waiting', expires: now + 12 * 60_000 }, now)).toContain('for 12 minutes');
  });
  it('says who answered and where the yes is given', () => {
    expect(deviceCodeLine({ status: 'asked', account: 'alice', by: 'macbook' })).toBe('macbook answered for @alice. Say yes there, after comparing the name and key below with its screen.');
  });
  it('says what came with the sign-in', () => {
    expect(deviceCodeLine({ status: 'joined', account: 'alice', joined: ['lab', 'notes'] })).toBe('Signed in to @alice: 2 projects.');
    expect(deviceCodeLine({ status: 'joined', account: 'alice', joined: ['lab'] })).toBe('Signed in to @alice: 1 project (lab).');
    expect(deviceCodeLine({ status: 'joined', account: 'alice', joined: [] })).toBe('Signed in to @alice: no projects yet.');
  });
  it('says why not, in the other device\'s words', () => {
    expect(deviceCodeLine({ status: 'failed', reason: 'this device is already @bob and is in 1 room(s).' })).toBe('Not signed in: this device is already @bob and is in 1 room(s).');
    expect(deviceCodeLine({ status: 'failed', reason: null })).toBe('Not signed in: the other device refused.');
  });
  it('knows when the code is finished', () => {
    expect(deviceCodeOver({ status: 'waiting' })).toBe(false);
    expect(deviceCodeOver({ status: 'asked' })).toBe(false);
    expect(deviceCodeOver({ status: 'joined' })).toBe(true);
    expect(deviceCodeOver({ status: 'failed' })).toBe(true);
    expect(deviceCodeOver(null)).toBe(true);
  });
  it("shows the account's person what to compare", () => {
    expect(addDeviceLine({ deviceName: 'zorin', device: 'ed25519:4665a6ec194a77aa00', names: [{ name: 'alice', role: 'human' }] })).toBe('"zorin" · key 4665a6ec194a… · with alice (human)');
    expect(addDeviceLine({ deviceName: 'zorin', device: 'ed25519:4665a6ec194a77aa00', names: [] })).toBe('"zorin" · key 4665a6ec194a…');
  });
  it('names the ask in the feed', () => {
    expect(askTitle({ room: 'lab' })).toBe('wants into lab');
    expect(askTitle({ room: null, scanned: true })).toBe('asks to be signed in to your account');
    expect(askTitle({ room: null })).toBe('wants to log in');
  });
});
