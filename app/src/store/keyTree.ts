/**
 * The account as a tree, and how sure a person is of somebody's new key (docs/moving-the-account-key.md).
 *
 * An account is one key and what it signed: the device that holds the account key at the top, every other device
 * under it, what runs on a device under that device. Authority goes down only. The page drew the devices as a flat
 * list (heard 2026-12-11: "there's no indentation and there's no indication of which one the root is"); these are
 * the rules the tree is drawn from, kept apart from the drawing so they can be tested.
 */
import type { AccountInfo, Device, KeyProof, MoveDevice } from '../types';

export type TreeDevice = Device & {
  /** After a move: where this device stands with the new key. */
  state?: MoveDevice['state'];
};

export type AccountTreeShape = {
  /**
   * The device the account key is on. null: this device does not hold it and nothing told it which device does
   * (a daemon from before the tree). The top row is then "on another device", never a guess.
   */
  holder: TreeDevice | null;
  /** Every other device of the account, this one first. */
  under: TreeDevice[];
  /**
   * After a move: the device whose key no longer counts. It is shown, struck through, with its way back. `back`:
   * a device of that name is in the account again, under a new key of its own (the same computer, signed in again).
   */
  retired: { name: string; key: string; at: number; back: boolean } | null;
  /** This device is the one at the top. */
  holdsHere: boolean;
  /**
   * This device is in no account: it holds no account key and is signed in to none. It is drawn by itself, never
   * under a key "on another device" that does not exist for it.
   */
  alone: boolean;
};

/**
 * Does this device hold the account key? Not the same as "has a key of its own": a device gets one with the first
 * project made on it, and stays signed in to an account whose key is on another device all the same (a phone with
 * a notes space of its own). It holds the account key when it has a key and the account it is in is not held
 * elsewhere, or when it made the move that brought the account to it (some projects may still be on the old key).
 *
 * Found 2026-12-11, in the first run of the page on a real daemon: the phone had a project of its own, so the page
 * took it for the holder and never offered "This key is lost…".
 */
export function holdsAccountKey(ownKey: string | null | undefined, account: AccountInfo | null): boolean {
  if (!ownKey) return false;
  if (account?.move?.here === 'made') return true;
  return !(account?.signedIn && account.holder && !account.holder.here);
}

export function accountTree(devices: Device[], account: AccountInfo | null, holdsRoot: boolean): AccountTreeShape {
  const move = account?.move ?? null;
  const states = new Map((move?.devices ?? []).map((d) => [d.name, d]));
  const withState = (d: Device): TreeDevice => {
    const m = states.get(d.name);
    return m ? { ...d, state: m.state, agents: d.agents ?? m.agents } : d;
  };
  const here = devices.find((d) => d.here) ?? null;
  // a device this one does not follow is not this device's account key, whatever it says of itself
  const followed = !move || move.here === 'made' || move.here === 'followed';
  let holder: Device | null = devices.find((d) => d.key) ?? null;
  if (!holder && holdsRoot) holder = here;
  if (!holder && account?.holder) {
    const named = devices.find((d) => d.name === account.holder!.name);
    holder = named ?? { ref: `holder:${account.holder.name}`, name: account.holder.name, online: account.holder.online, here: account.holder.here };
  }
  const under = devices.filter((d) => d !== holder && d.ref !== holder?.ref).map(withState);
  under.sort((a, b) => Number(b.here) - Number(a.here));
  // the device that lost the key is not listed by the daemon after the move; one of that name under the new key is
  // the same computer signed in again, as a new device
  const retired = move && followed && move.from !== holder?.name ? { name: move.from, key: move.oldKey, at: move.at, back: under.some((d) => d.name === move.from) } : null;
  return {
    holder: holder ? withState(holder) : null,
    under,
    retired,
    holdsHere: !!holder?.here,
    alone: !holder && !account?.signedIn && under.every((d) => d.here),
  };
}

/** The line under a device in the tree: what it is to the account right now. */
export function deviceLine(d: TreeDevice, holderName: string | null): string {
  if (d.state === 'asked') return d.here ? 'Asked whether to follow the new key' : 'Told of the new key · waiting for its own yes, on that device';
  if (d.state === 'away') return 'Off since before the move · it is asked when it comes back';
  if (d.state === 'refused') return d.here ? 'This device said "it was not me": it stays with the old key' : 'Its person said "it was not me" · it stays with the old key';
  const where = d.here ? 'This device' : d.online ? 'Online' : 'Offline';
  return holderName ? `${where} · signed in by the account key` : where;
}

export type KeyStrength = { level: 0 | 1 | 2 | 3; word: 'not verified' | 'weak' | 'fair' | 'strong'; why: string };

/**
 * How much a person knows before letting a friend's new account key in.
 *
 * Three of the four checks prove the PERSON: they are moving a key. Only the code proves the KEY: this one and no
 * other. Someone who knows a move is coming can announce a key of their own the same hour; a call, a meeting and an
 * e-mail all come out "yes, I moved", and none of them tells the two keys apart. So: without the code, never more
 * than weak, however much else was done. The code alone is fair (the key matches, but who read it out?). The code
 * and at least one check of the person is strong.
 */
export function keyStrength(proofs: readonly KeyProof[]): KeyStrength {
  const set = new Set(proofs);
  const person = (['call', 'person', 'channel'] as const).filter((p) => set.has(p)).length;
  if (!set.size) return { level: 0, word: 'not verified', why: 'Nothing was checked. Anyone who can reach these projects could have announced this key.' };
  if (!set.has('code')) return { level: 1, word: 'weak', why: 'You know they are moving a key. You do not know it is THIS key: compare the code.' };
  if (!person) return { level: 2, word: 'fair', why: 'The key matches the code you were given. One check that it was really them who gave it makes this strong.' };
  return { level: 3, word: 'strong', why: 'The key is the one they hold, and it was them who told you.' };
}

/** A device's name typed by hand, as the yes to retiring its key: the rule is the shared piece's (TypeToConfirm). */
export { sameName } from '../pending-pearkit/confirmName';

/** A key's short code as it is read aloud: pairs of digits. "410793" is "41 07 93". */
export { codePairs as codeWords } from '../pending-pearkit/keyEnds';
