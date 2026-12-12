/** The account as a tree, and how sure a person is of a new key. */
import { describe, expect, it } from 'vitest';
import type { AccountInfo, Device, KeyMove } from '../types';
import { accountTree, codeWords, deviceLine, holdsAccountKey, keyStrength, sameName } from './keyTree';

const phone: Device = { ref: 'k:phone', name: 'Guy phone', online: true, here: true };
const mac: Device = { ref: 'k:mac', name: 'MacBook Pro 6', online: false, here: false };
const mini: Device = { ref: 'k:mini', name: 'mac-mini', online: true, here: false, agents: ['kimi-mini'] };
const account = (more: Partial<AccountInfo> = {}): AccountInfo => ({ holdsKey: false, signedIn: true, name: 'guy', rooms: 6, out: null, left: [], ...more });
const move = (more: Partial<KeyMove> = {}): KeyMove => ({ at: 1, to: 'Guy phone', from: 'MacBook Pro 6', oldKey: 'bip340:aaaa', newKey: 'bip340:bbbb', code: '410793', here: 'made', devices: [{ name: 'mac-mini', online: true, state: 'asked' }], people: [], projects: { owned: 6, guest: 3 }, ...more });

describe('the account as a tree', () => {
  it('the device that holds the account key is at the top, the others under it, this one first', () => {
    const t = accountTree([mini, phone, { ...mac, key: true }], account(), false);
    expect(t.holder?.name).toBe('MacBook Pro 6');
    expect(t.under.map((d) => d.name)).toEqual(['Guy phone', 'mac-mini']);
    expect(t.holdsHere).toBe(false);
  });

  it('this device at the top when it holds the key, whatever the list says', () => {
    const t = accountTree([phone, mini], account({ holdsKey: true, signedIn: false }), true);
    expect(t.holder?.name).toBe('Guy phone');
    expect(t.holdsHere).toBe(true);
    expect(t.under.map((d) => d.name)).toEqual(['mac-mini']);
  });

  it('nothing says which device holds the key: the top is not guessed', () => {
    const t = accountTree([phone, mac, mini], account(), false);
    expect(t.holder).toBeNull();
    expect(t.under).toHaveLength(3);
  });

  it('the holder named by the account, when the device list does not mark it', () => {
    const t = accountTree([phone, mac], account({ holder: { name: 'MacBook Pro 6', here: false, online: false } }), false);
    expect(t.holder?.ref).toBe('k:mac');
    expect(t.under.map((d) => d.name)).toEqual(['Guy phone']);
  });

  it('after a move: the new holder at the top, the old one retired and listed apart, each device with its state', () => {
    const t = accountTree([{ ...phone, key: true }, mini], account({ holdsKey: true, move: move() }), true);
    expect(t.holder?.name).toBe('Guy phone');
    expect(t.retired).toMatchObject({ name: 'MacBook Pro 6', key: 'bip340:aaaa', back: false });
    expect(t.under).toEqual([{ ...mini, state: 'asked' }]);
  });

  it('a device in no account stands by itself, under no key', () => {
    const only = [{ ref: 'ed25519:aa', name: 'MacBook Pro 6', online: true, here: true }];
    const t = accountTree(only, { name: 'guy', signedIn: false } as never, false);
    expect(t.holder).toBeNull();
    expect(t.alone).toBe(true);
    // signed in to an account whose daemon cannot say where the key is: the key is on another device
    expect(accountTree(only, { name: 'guy', signedIn: true } as never, false).alone).toBe(false);
    // it holds the key itself
    expect(accountTree(only, { name: 'guy', signedIn: false } as never, true).alone).toBe(false);
  });

  it('the computer that lost the key, signed in again: in the tree as a new device, its old key still listed as retired', () => {
    const again = { ...mac, ref: 'ed25519:new', here: true, online: true };
    const t = accountTree([again, { ...phone, here: false, key: true }, mini], account({ signedIn: true, move: move({ here: 'followed' }) }), false);
    expect(t.holder?.name).toBe('Guy phone');
    expect(t.under.map((d) => d.name)).toEqual(['MacBook Pro 6', 'mac-mini']);
    expect(t.retired).toMatchObject({ name: 'MacBook Pro 6', back: true });
  });

  it('a device that has not followed the move keeps the tree it knows: nothing is retired on its page', () => {
    const t = accountTree([{ ...mini, here: true }, { ...mac, key: true }, { ...phone, here: false }], account({ move: move({ here: 'asked' }) }), false);
    expect(t.holder?.name).toBe('MacBook Pro 6');
    expect(t.retired).toBeNull();
  });

  it('says what each device is to the account', () => {
    expect(deviceLine({ ...mini }, 'MacBook Pro 6')).toBe('Online · signed in by the account key');
    expect(deviceLine({ ...mini, state: 'asked' }, 'Guy phone')).toMatch(/waiting for its own yes/);
    expect(deviceLine({ ...mac, state: 'away' }, 'Guy phone')).toMatch(/asked when it comes back/);
    expect(deviceLine({ ...phone }, null)).toBe('This device');
  });
});

describe('a key of its own is not the account key', () => {
  const acct = (a: Partial<AccountInfo>) => ({ holdsKey: false, signedIn: false, name: 'guy', rooms: 0, ...a }) as AccountInfo;
  it('no key on this device: it holds nothing', () => {
    expect(holdsAccountKey(null, acct({ signedIn: true, holder: { name: 'MacBook', here: false, online: false } }))).toBe(false);
  });
  it('a phone that made one project of its own, signed in to the account on the computer: the computer holds the key', () => {
    expect(holdsAccountKey('bip340:aa', acct({ holdsKey: true, signedIn: true, holder: { name: 'MacBook', here: false, online: false } }))).toBe(false);
  });
  it('the device the account was made on holds it; so does one whose account is not known yet', () => {
    expect(holdsAccountKey('bip340:aa', acct({ holdsKey: true, holder: { name: 'MacBook', here: true, online: true } }))).toBe(true);
    expect(holdsAccountKey('bip340:aa', null)).toBe(true);
  });
  it('the device that made the move holds it, even while a project is still on the old key', () => {
    const move = { here: 'made' } as KeyMove;
    expect(holdsAccountKey('bip340:aa', acct({ holdsKey: true, signedIn: true, move, holder: { name: 'MacBook', here: false, online: false } }))).toBe(true);
  });
});

describe('how sure a person is of a new key', () => {
  it('nothing checked is not verified', () => {
    expect(keyStrength([]).word).toBe('not verified');
  });

  it('without the code it is never more than weak, however much else was done', () => {
    expect(keyStrength(['call']).word).toBe('weak');
    expect(keyStrength(['call', 'person', 'channel']).word).toBe('weak');
  });

  it('the code alone is fair; the code and one check of the person is strong', () => {
    expect(keyStrength(['code']).word).toBe('fair');
    expect(keyStrength(['code', 'call']).word).toBe('strong');
    expect(keyStrength(['channel', 'code']).level).toBe(3);
  });
});

describe('the yes that is typed', () => {
  it("the device's name, in any case and spacing, and nothing else", () => {
    expect(sameName('macbook pro 6', 'MacBook Pro 6')).toBe(true);
    expect(sameName(' MacBookPro6 ', 'MacBook Pro 6')).toBe(true);
    expect(sameName('MacBook Pro', 'MacBook Pro 6')).toBe(false);
    expect(sameName('', 'MacBook Pro 6')).toBe(false);
    expect(sameName('', '')).toBe(false);
  });

  it('a short code is read in pairs', () => {
    expect(codeWords('410793')).toBe('41 07 93');
    expect(codeWords('41-07-93')).toBe('41 07 93');
  });
});
