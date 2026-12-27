/**
 * The files page's rules, without the components: where a shared file stands on this device, and what PearKit's
 * file views are told about it. Every shared file comes down to every device on its own, so a file is either on
 * this device (a small tick, no word: there is nothing to pause or stop here, so nothing is "Active") or it is
 * "Not downloaded". While it comes down it says PearKit's "Downloading 48%", with its bar and pie.
 */
import { describeShareState } from 'pearkit';
import { fileViewFrom, fileViewKindOf, type FileViewItem, type FileViewMode } from 'pearkit';
import { documentLogic } from 'pearkit';
import type { FileEntry } from './types';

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
 *  - `offline`: not here, and nobody online has it right now.
 *  - `failed`: a download that was asked for here gave up; `note` says why.
 */
export type FileStanding = 'here' | 'downloading' | 'away' | 'offline' | 'failed';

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

export function fileStanding(f: Pick<FileEntry, 'local' | 'providers' | 'fetching'>, { transfer, listAt = 0, asked, failed }: FileSituation = {}): FileStanding {
  if (f.local || transfer?.done) return 'here';
  if (asked) return 'downloading';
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
  // not here: one phrase, whoever has it. A file nobody online has is dimmed: a touch can not bring it down now.
  return { ...base, status: NOT_DOWNLOADED, shortStatus: NOT_DOWNLOADED, tone: 'plain', dim: standing === 'offline' };
}

/** The one phrase for a file whose bytes are not on this device. */
export const NOT_DOWNLOADED = 'Not downloaded';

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
  const away = standings.filter((s) => s !== 'here').length;
  const coming = standings.filter((s) => s === 'downloading').length;
  const parts = [`${n} file${n === 1 ? '' : 's'}`];
  if (away) parts.push(coming === away ? `${coming} downloading` : `${away} not downloaded`);
  if (held && away < n) parts.push(`${held} on this device`);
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
  if (status === 404) return 'It is not on this device, and nobody online has it right now.';
  return `Could not open it (${status}).`;
}
