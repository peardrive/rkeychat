/**
 * What comes down to this device by itself: the words of the setting (Settings › Downloads). The rule itself is the
 * daemon's (src/file-keep.js, `downloadRule`); the owner, 2026-12-09: "touch above a size. downloads should be
 * selective or auto when desired. it should be a setting by default".
 */
import type { Downloads } from '../types';

const MB = 1024 * 1024;

export const DOWNLOAD_MODES: { value: Downloads['mode']; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'size', label: 'Up to a size' },
  { value: 'touch', label: 'On a touch' },
];

/** The sizes offered; the same four as the daemon's `DOWNLOAD_SIZES`. */
export const DOWNLOAD_SIZES: { value: string; label: string }[] = [10 * MB, 50 * MB, 200 * MB, 1024 * MB].map((n) => ({ value: String(n), label: sizeLabel(n) }));

/** 52428800 → "50 MB", 1073741824 → "1 GB": whole numbers where the size is one. */
export function sizeLabel(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${Number.isInteger(v) ? v : v.toFixed(1)} ${units[i]}`;
}

/** The few words beside the block's title. */
export function downloadsBlurb(rule: Downloads | null): string {
  if (!rule) return 'what comes to this device by itself';
  if (rule.mode === 'all') return 'everything comes by itself';
  if (rule.mode === 'touch') return 'only what you touch';
  return `by itself up to ${sizeLabel(rule.most)}`;
}

/** What the choice means, in a sentence under the control. */
export function downloadsHint(rule: Downloads): string {
  if (rule.mode === 'all') return 'Every file shared in your projects and chats comes to this device by itself.';
  if (rule.mode === 'touch') return 'Nothing comes by itself. A file says "Not downloaded" until you touch it.';
  return `Files up to ${sizeLabel(rule.most)} come by themselves. A bigger one says "Not downloaded" until you touch it.`;
}
