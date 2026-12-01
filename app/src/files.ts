/**
 * The files page's rules, without the components: where a shared file stands on this device, and what PearKit's
 * file views are told about it. The words are PearKit's universal ones (`describeShareState`): "Active" for a
 * file that is here, "Downloading 48%" with its bar and pie while it comes down.
 */
import { describeShareState } from 'pearkit/share-state';
import { fileViewFrom, fileViewKindOf, type FileViewItem, type FileViewMode } from 'pearkit/files';
import type { FileEntry } from './types';

/** One download as the daemon last told it (`file-progress`). `at`: when that was, in ms. */
export type Transfer = { percent: number; done: boolean; at: number };

export const transferKey = (topic: string, hash: string) => `${topic}/${hash}`;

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
 *  - `away`: somebody online has it; a touch downloads it.
 *  - `offline`: nobody online has it right now.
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

/** The daemon's reasons, in the few words a status line holds. */
export function failureNote(message: string | null | undefined): string {
  const m = String(message ?? '').toLowerCase();
  if (m.includes('nobody online')) return 'Nobody online has it';
  if (m.includes('nothing arrived') || m.includes('timed out')) return 'Stalled, try again';
  if (m.includes('removed from this room')) return 'Removed by an admin';
  if (m.includes('no such file')) return 'No longer shared';
  return 'Could not download';
}

/** What PearKit's file views are given for one file. `detail` and `thumbnail` are the page's (size, who, when; a picture that is here). */
export function fileViewItemOf(f: FileEntry, situation: FileSituation & { detail?: string | null; thumbnail?: string | null } = {}): FileViewItem<FileEntry> {
  const standing = fileStanding(f, situation);
  const base = { id: f.hash, name: f.name, kind: f.mime?.startsWith('image/') ? ('image' as const) : f.mime?.startsWith('video/') ? ('video' as const) : f.mime?.startsWith('audio/') ? ('audio' as const) : fileViewKindOf(f.name), detail: situation.detail ?? null, extra: f };
  if (standing === 'here') {
    const v = describeShareState({ kind: 'active' });
    return { ...base, status: v.label, shortStatus: v.shortLabel, tone: v.tone, thumbnail: situation.thumbnail ?? null };
  }
  if (standing === 'downloading') {
    const percent = situation.transfer && !situation.transfer.done ? situation.transfer.percent : 0;
    const v = describeShareState({ kind: 'downloading', percent });
    return { ...base, status: v.label, shortStatus: v.shortLabel, tone: v.tone, bar: v.bar, download: percent / 100 };
  }
  if (standing === 'failed') {
    const v = describeShareState({ kind: 'attention', note: failureNote(situation.failed) });
    return { ...base, status: v.label, shortStatus: 'Failed', tone: v.tone };
  }
  if (standing === 'away') return { ...base, status: 'Not downloaded', shortStatus: 'Not here', tone: 'plain' };
  return { ...base, status: 'Unavailable', shortStatus: 'Unavailable', tone: 'plain', dim: true };
}

/** "6 files · 2 not on this device": the line over the files. */
export function filesSummary(standings: FileStanding[]): string {
  const n = standings.length;
  const away = standings.filter((s) => s !== 'here').length;
  const coming = standings.filter((s) => s === 'downloading').length;
  const head = `${n} file${n === 1 ? '' : 's'}`;
  if (!away) return head;
  return coming === away ? `${head} · ${coming} downloading` : `${head} · ${away} not on this device`;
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
