/**
 * The words for signing a device in (docs/how-a-device-signs-in.md; components/DeviceSignIn.tsx).
 *
 * The NEW device shows its own code. A device that holds the account scans or pastes it, is shown the new device's
 * name and the start of its key, and says yes. Nothing is pasted on the new device (Guy, 2026-12-09: "the linux
 * should give a key that i can scan").
 *
 * In between, the new device's own person is asked first (Guy, the same day: "a simple confirm ... check the details
 * before signing the opposite side of the handshake. Don't trust, verify"): the new device shows who answered, and
 * signs and sends nothing until they say yes.
 */
import type { DeviceCode, LoginAsk } from '../types';

/** The start of a device's key, as both screens show it: twelve characters after the `ed25519:` in front. */
export function keyStart(ref: string | null | undefined): string {
  const hex = String(ref ?? '').replace(/^[a-z0-9]+:/i, '');
  return hex ? `${hex.slice(0, 12)}…` : '';
}

/** A sign-in code is a link like every other (docs/links.md). What kind it is, only the daemon reads. */
export const looksLikeCode = (s: unknown): s is string => typeof s === 'string' && /^pearcore:\/\/\S+$/i.test(s.trim());

/** On the new device, under its code: where it stands. */
export function deviceCodeLine(c: Pick<DeviceCode, 'status' | 'account' | 'by' | 'reason' | 'joined' | 'expires'> | null, now = Date.now()): string {
  if (!c || c.status === 'none') return 'No code is showing.';
  if (c.status === 'waiting') {
    const m = c.expires ? Math.max(1, Math.ceil((c.expires - now) / 60_000)) : 60;
    return `Waiting for a device of your account to scan it. Good once, for ${m >= 60 ? 'an hour' : m === 1 ? 'a minute' : `${m} minutes`}.`;
  }
  if (c.status === 'confirm') return `${c.by ?? 'A device'} answered for @${c.account ?? 'an account'}. Nothing is signed yet: compare the two keys with that device's screen, then say yes or no here.`;
  if (c.status === 'asked') return `You said yes here. Now say yes on ${c.by ?? 'the other device'}, after comparing this device's name and key with its screen.`;
  if (c.status === 'joining') return `Yes from ${c.by ?? 'the other device'}: the projects are coming.`;
  if (c.status === 'joined') {
    const n = c.joined?.length ?? 0;
    return `Signed in to @${c.account ?? 'the account'}: ${n === 0 ? 'no projects yet' : n === 1 ? `1 project (${c.joined![0]})` : `${n} projects`}.`;
  }
  return `Not signed in: ${String(c.reason ?? 'the other device refused').replace(/\.$/, '')}.`;
}

/** Is this device's person being asked about the device that answered? */
export const deviceCodeAsksHere = (c: Pick<DeviceCode, 'status'> | null | undefined) => c?.status === 'confirm';

/** Is the code finished, one way or the other? */
export const deviceCodeOver = (c: Pick<DeviceCode, 'status'> | null) => !c || c.status === 'none' || c.status === 'joined' || c.status === 'failed';

/** On the account's device: who the new device says it is, to compare with the new device's own screen. */
export function addDeviceLine(a: Pick<LoginAsk, 'deviceName' | 'device' | 'names'>): string {
  const names = a.names?.map((n) => `${n.name} (${n.role})`).join(', ');
  return `"${a.deviceName}" · key ${keyStart(a.device)}${names ? ` · with ${names}` : ''}`;
}

/** What a device at the door wants, for the feed ("guy-phone wants to log in"). */
export function askTitle(a: Pick<LoginAsk, 'room' | 'scanned'>): string {
  if (a.room) return `wants into ${a.room}`;
  return a.scanned ? 'asks to be signed in to your account' : 'wants to log in';
}
