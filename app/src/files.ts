/**
 * The files page's rules, without the components: where a shared file stands on this device, and what PearKit's
 * file views are told about it. Every shared file comes down to every device on its own, so a file is either on
 * this device (a small tick, no word: there is nothing to pause or stop here, so nothing is "Active") or it is
 * "Not downloaded". While it comes down it says PearKit's "Downloading 48%", with its bar and pie.
 */
import { describeShareState } from 'pearkit';
import { fileViewFrom, fileViewKindOf, type FileViewItem, type FileViewMode } from 'pearkit';
import { documentLogic } from 'pearkit';
import type { FileEntry, FileHeld } from './types';

/** One download as the daemon last told it (`file-progress`). `at`: when that was, in ms. */
export type Transfer = { percent: number; done: boolean; at: number };

export const transferKey = (topic: string, hash: string) => `${topic}/${hash}`;

/** A file was taken off this device: the download that said it had arrived is forgotten. */
export function withoutTransfer<T>(transfers: Record<string, T>, topic: string, hash: string): Record<string, T> {
  const key = transferKey(topic, hash);
  if (!(key in transfers)) return transfers;
  const { [key]: _gone, ...rest } = transfers;
  return rest;
}

/** The store's next word on a download. A file that arrived stays arrived: a late number does not undo it. */
export function nextTransfer(had: Transfer | undefined, ev: { percent: number; done?: boolean }, at = Date.now()): Transfer {
  if (ev.done) return { percent: 100, done: true, at };
  if (had?.done) return had;
  const p = Number.isFinite(ev.percent) ? Math.min(100, Math.max(0, ev.percent)) : 0;
  return { percent: p, done: false, at };
}

/**
 * Where a file stands:
 *  - `here`: its bytes are on this device.
 *  - `downloading`: the daemon is bringing it down.
 *  - `away`: not here, and somebody online has it (it was removed from this device, or is about to come down).
 *  - `offline`: not here, and nobody online has it right now (`held` says whose it is, when the daemon knows).
 *  - `gone`: not here, and no device of the project holds it any more: no touch can bring it down.
 *  - `failed`: a download that was asked for here gave up; `note` says why.
 */
export type FileStanding = 'here' | 'downloading' | 'away' | 'offline' | 'gone' | 'failed';

export type FileSituation = {
  /** The daemon's last word on its download. */
  transfer?: Transfer | null;
  /** When the list this entry came from was loaded, in ms. */
  listAt?: number;
  /** A download asked for from this page and not answered yet. */
  asked?: boolean;
  /** Why the last download asked for here gave up. */
  failed?: string | null;
};

export function fileStanding(f: Pick<FileEntry, 'local' | 'providers' | 'fetching' | 'held'>, { transfer, listAt = 0, asked, failed }: FileSituation = {}): FileStanding {
  if (f.local || transfer?.done) return 'here';
  if (asked) return 'downloading';
  // before "failed": a file no device holds did not fail, there is nothing to try again
  if (!f.fetching && f.held?.state === 'nobody') return 'gone';
  if (failed) return 'failed';
  // a number is believed while the list agrees, or when it is newer than the list: a download the daemon gave up
  // on (nothing arrived for 90 s) says nothing more, and the next list no longer has it as fetching
  if (f.fetching || (transfer && transfer.at > listAt)) return 'downloading';
  return f.providers > 0 ? 'away' : 'offline';
}

/**
 * In a conversation, a file that waits for a touch (`Attachment.waits`: this device's rule keeps it, or it was
 * taken off this device): `away` until it is touched, `fetching` while it comes, nothing once it is here.
 */
export function waitingState(a: { waits?: boolean; kind?: string }, { arrived, asked }: { arrived?: boolean; asked?: boolean } = {}): 'away' | 'fetching' | undefined {
  if (!a.waits || a.kind !== 'file' || arrived) return undefined;
  return asked ? 'fetching' : 'away';
}

/** The daemon's reasons, in the few words a status line holds. */
export function failureNote(message: string | null | undefined): string {
  const m = String(message ?? '').toLowerCase();
  if (m.includes('no device holds')) return 'Not found';
  if (m.includes('has this file is off')) return 'Offline';
  if (m.includes('nobody online')) return 'Nobody online has it';
  if (m.includes('nothing arrived') || m.includes('timed out')) return 'Stalled, try again';
  if (m.includes('removed from this room')) return 'Removed by an admin';
  if (m.includes('no such file')) return 'No longer shared';
  return 'Could not download';
}

/**
 * Where a file of the project's sources folder sits, as its row says it: "in sources", "in sources/threads". Null
 * for a file a message brought. (A file saved in that folder is in the space by the app itself, with no message.)
 */
export function sourcePlace(f: Pick<FileEntry, 'source'>): string | null {
  if (!f.source) return null;
  const i = f.source.lastIndexOf('/');
  return i < 0 ? 'in sources' : `in sources/${f.source.slice(0, i)}`;
}

/** What PearKit's file views are given for one file. `detail` and `thumbnail` are the page's (size, who, when; a picture that is here). */
export function fileViewItemOf(f: FileEntry, situation: FileSituation & { detail?: string | null; thumbnail?: string | null } = {}): FileViewItem<FileEntry> {
  const standing = fileStanding(f, situation);
  const base = { id: f.hash, name: f.name, kind: f.mime?.startsWith('image/') ? ('image' as const) : f.mime?.startsWith('video/') ? ('video' as const) : f.mime?.startsWith('audio/') ? ('audio' as const) : fileViewKindOf(f.name), detail: situation.detail ?? null, extra: f };
  // here: the tick says it, and no word
  if (standing === 'here') return { ...base, here: true, thumbnail: situation.thumbnail ?? null };
  if (standing === 'downloading') {
    const percent = situation.transfer && !situation.transfer.done ? situation.transfer.percent : 0;
    const v = describeShareState({ kind: 'downloading', percent });
    return { ...base, status: v.label, shortStatus: v.shortLabel, tone: v.tone, bar: v.bar, download: percent / 100 };
  }
  if (standing === 'failed') {
    const v = describeShareState({ kind: 'attention', note: failureNote(situation.failed) });
    return { ...base, status: v.label, shortStatus: 'Failed', tone: v.tone };
  }
  // not here: one phrase, whoever has it. A file nobody online has is dimmed: a touch can not bring it down now,
  // and its line says where it is instead (the device that is off, or no device at all).
  const where = standing === 'offline' || standing === 'gone' ? heldStatus(f.held) : null;
  return { ...base, status: where?.status ?? NOT_DOWNLOADED, shortStatus: where?.short ?? NOT_DOWNLOADED, tone: 'plain', dim: standing === 'offline' || standing === 'gone' };
}

/** The one phrase for a file whose bytes are not on this device. */
export const NOT_DOWNLOADED = 'Not downloaded';

const namesOf = (held: FileHeld) => (held.devices ?? []).map((d) => d.name).filter(Boolean);
const listed = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * A file's line when no device that is on holds it, in the few words a row has. The words are Guy's (2026-12-30):
 * "on Zorin, offline", then simply "offline", and "not found" for one no device has any more.
 */
export function heldStatus(held: FileHeld | null | undefined): { status: string; short: string } | null {
  if (!held) return null;
  const names = namesOf(held);
  if (held.state === 'nobody') return { status: 'Not found', short: 'Not found' };
  if (held.state === 'off') return { status: names.length ? `On ${listed(names)}, offline` : 'Offline', short: 'Offline' };
  return { status: 'Offline', short: 'Offline' };
}

/**
 * What the page says when such a file is touched, instead of trying a download that cannot work (Guy, 2026-12-30:
 * "There's a ton ... that still aren't responding"). `when`: when it was shared, already in words.
 * `canDelete`: the reader may take it off everyone's list (the project's owner) and nobody holds it.
 */
export function heldCopy(f: Pick<FileEntry, 'name' | 'by' | 'held'>, { when, owner }: { when?: string | null; owner?: boolean } = {}): { title: string; description: string; canDelete: boolean } | null {
  const held = f.held;
  if (!held) return null;
  const names = namesOf(held);
  const shared = `${f.by} shared it${when ? `, ${when}` : ''}.`;
  if (held.state === 'nobody') {
    return {
      title: 'Not found',
      description: `${f.name}: ${shared} No device of this project has it any more. It comes back by itself if a device finds the same file again in the project's folder. ${owner ? 'You can take it off the list for everyone.' : "The project's owner can take it off the list."}`,
      canDelete: !!owner,
    };
  }
  if (held.state === 'off') {
    return {
      title: names.length ? `On ${listed(names)}, offline` : 'Offline',
      description: `${f.name}: ${shared} It can be downloaded when ${names.length > 1 ? 'one of those devices' : 'that device'} is online again.`,
      canDelete: false,
    };
  }
  return {
    title: 'Offline',
    description: `${f.name}: ${shared} ${names.length ? `Not heard from yet: ${listed(names)}. If ${names.length === 1 ? 'it has' : 'one of them has'} the file, it can be downloaded once that device is online.` : 'It can be downloaded when a device that has it is online.'}`,
    canDelete: false,
  };
}

/** The toast for a download that was asked for and could not be had: the title says so, or says where the file is. */
export function downloadFailure(name: string, message: string | null | undefined): { title: string; description: string } {
  const m = String(message ?? '').toLowerCase();
  if (m.includes('no device holds')) return { title: `${name}: not found`, description: 'No device of this project has it any more.' };
  const off = /has this file is off \(([^)]*)\)/.exec(String(message ?? ''));
  if (off) return { title: `${name}: offline`, description: off[1] ? `It is on ${off[1]}, which is offline.` : 'It can be downloaded when its device is online again.' };
  return { title: `Could not download ${name}`, description: failureNote(message) };
}

export type FileMenuKey = 'open' | 'save' | 'send' | 'forward' | 'where' | 'download' | 'name' | 'remove' | 'delete';
/** `caution`: takes something away that a press brings back (the warning colour). `danger`: for good (red). */
export type FileMenuEntry = { key: FileMenuKey; label: string; tone?: 'caution' | 'danger'; disabled?: boolean };

/**
 * A file's menu on the Files page: which entries, in which order, in which colour.
 *
 * Guy, memo 2027-01-01T21-04-00: "remove from this device, should be down at the bottom, just above delete for
 * everyone, because it's in the danger zone. And I think that one should just be like yellow or something. I don't
 * think it needs to be red. Red is just scary." And of "Share to…": it "implies that I'm going to be able to use it
 * somewhere on my phone", so that name went to what it promised ("a save or like send option, which opens up the
 * iOS list": `send`, where the device has such a list), and the file sent inside the app is "Forward to a space…".
 *
 * `save`: a copy saved outside the app (a computer). `send`: the phone's own share list (sendOut.ts).
 */
export function fileMenu(
  standing: FileStanding,
  { owner, held, canSave, canSend }: { owner?: boolean; held?: boolean; canSave?: boolean; canSend?: boolean } = {},
): FileMenuEntry[] {
  const out: FileMenuEntry[] = [];
  if (standing === 'here') {
    out.push({ key: 'open', label: 'Open' });
    if (canSave) out.push({ key: 'save', label: 'Save a copy' });
    if (canSend) out.push({ key: 'send', label: 'Save or send…' });
    out.push({ key: 'forward', label: 'Forward to a space…' });
  } else if (standing !== 'downloading') {
    if (held && (standing === 'offline' || standing === 'gone')) out.push({ key: 'where', label: 'Where is it?' });
    else out.push({ key: 'download', label: standing === 'failed' ? 'Try again' : 'Download to this device', disabled: standing === 'offline' });
  }
  out.push({ key: 'name', label: 'Copy its name' });
  // the two that take something away stand last, together: the one a download undoes, then the one nothing undoes
  if (standing === 'here') out.push({ key: 'remove', label: 'Remove from this device', tone: 'caution' });
  if (owner) out.push({ key: 'delete', label: 'Delete for everyone', tone: 'danger' });
  return out;
}

/**
 * What a touch on a file that is here opens: PearKit's media viewer (a picture, film, sound), the document viewer
 * (Markdown, text), or the document viewer's "no preview" page. A touch always opens the file; it never copies a link.
 */
export type FileOpens = 'media' | 'document' | 'none';

export function fileOpens(f: Pick<FileEntry, 'name' | 'mime'>, viewable: boolean): FileOpens {
  if (viewable) return 'media';
  return documentLogic.documentKindOf(f) ? 'document' : 'none';
}

/**
 * "6 files · 2 not downloaded · 48 MB on this device": the line over the files. `held`: what the files that are
 * here take on this device, already in words ("48 MB"); left out, the line does not say.
 */
export function filesSummary(standings: FileStanding[], held?: string | null): string {
  const n = standings.length;
  const gone = standings.filter((s) => s === 'gone').length;
  const away = standings.filter((s) => s !== 'here' && s !== 'gone').length;
  const coming = standings.filter((s) => s === 'downloading').length;
  const parts = [`${n} file${n === 1 ? '' : 's'}`];
  if (away) parts.push(coming === away ? `${coming} downloading` : `${away} not downloaded`);
  if (gone) parts.push(`${gone} not found`);
  if (held && away + gone < n) parts.push(`${held} on this device`);
  return parts.join(' · ');
}

/** The bytes the files that are here take on this device. */
export function bytesHere(files: Pick<FileEntry, 'size'>[], standings: FileStanding[]): number {
  return files.reduce((sum, f, i) => sum + (standings[i] === 'here' ? f.size ?? 0 : 0), 0);
}

/**
 * What the page asks before a file is taken off this device. `others`: how many other devices online hold it
 * (the list counts this one among its holders when the file is here).
 */
export function removeCopy(f: Pick<FileEntry, 'name' | 'providers'>): { title: string; description: string; confirm: string; last: boolean } {
  const others = Math.max(0, (f.providers ?? 0) - 1);
  const last = others === 0;
  return {
    title: `Remove ${f.name} from this device?`,
    description: last
      ? 'No other device online has this file right now. If none of them kept it, removing it here takes it from everyone.'
      : 'It stays in the conversation, and can be downloaded again while another device has it.',
    confirm: 'Remove',
    last,
  };
}

const VIEW_KEY = 'rkc.app.files-view';

/** The view last chosen on this device (list, expanded or grid). */
export function readFilesView(read: (k: string) => string | null = (k) => { try { return localStorage.getItem(k); } catch { return null; } }): FileViewMode {
  return fileViewFrom(read(VIEW_KEY));
}

export function writeFilesView(mode: FileViewMode) {
  try { localStorage.setItem(VIEW_KEY, mode); } catch { /* a private window: the choice lasts the visit */ }
}

/** Pictures across in the grid, for the width the page has. */
export function gridColumnsFor(width: number): number {
  if (!(width > 0)) return 3;
  return Math.max(3, Math.min(8, Math.floor(width / 150)));
}

/** The daemon's answers for a file it could not hand over, in words for a person (PearKit's DocumentViewer, `failureText`). */
export function documentFailure(status: number, body = ''): string {
  const b = body.toLowerCase();
  if (b.includes('removed from this device')) return 'It was removed from this device. Download it again from the files page.';
  if (status === 410) return 'It was removed from this project by an admin.';
  if (b.includes('no device holds')) return 'Not found: no device has this file any more.';
  if (b.includes('has this file is off')) return 'Offline: the device that has this file is not on.';
  if (status === 404) return 'It is not on this device, and nobody online has it right now.';
  return `Could not open it (${status}).`;
}
