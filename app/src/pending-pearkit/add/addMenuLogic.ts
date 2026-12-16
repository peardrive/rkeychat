// STAGED COPY, to delete: PearKit develop (0ed7202, feat/chat-guides) addMenuLogic.ts, copied 2026-12-16 only because the
// app's PearKit (feat/chat-shell) is not on develop yet. Guy chose release first, swap after: when develop has both
// branches, point the app at it and delete this folder (AddMenu/USING.md, "Ways it has been got wrong" 4).
/**
 * The rules of the chat's add menu, with no screen: the standard things it offers, their colours, and where the
 * fan-out stack puts its cards in the room it has.
 *
 * The add menu comes in two versions, side by side, and the app's builder picks one (the owner, 2026-12-09):
 * `AddMenu`, the familiar popover with room to explain each thing, and `AddStack`, the cards that fan up out of the
 * button like a Dock stack. Asked for "the add menu" without being told which, an agent asks which one.
 */
import type { IconSource } from '../../../../../pearkit--projects-shell/src/icons/Icon';

/** What a thing is, for its colour. `space`: a source connected from a space (someone's GIF collection). */
export type AddKind = 'files' | 'media' | 'voice' | 'video' | 'gif' | 'space' | 'other';

export interface AddItem {
  key: string;
  /** The short name, on a stack card: `Files`, `Media`, `Voice`. */
  label: string;
  /** The longer name, in the familiar menu: `Add files`, `Record a voice memo`. Default `label`. */
  title?: string;
  /** One quiet line that explains it (the familiar menu shows it; the stack does not). */
  description?: string;
  icon: IconSource;
  kind?: AddKind;
  /** One letter that picks it while the menu is open (`F`). */
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}

export interface AddHandlers {
  files?: () => void;
  media?: () => void;
  voice?: () => void;
  video?: () => void;
  gif?: () => void;
}

/**
 * The standard things to add, in the standard order and words, for the handlers given (a thing with no handler is
 * left out). Connected sources go after them: `[...standardAddItems(h), { key: 'jen-gifs', kind: 'space', … }]`.
 */
export function standardAddItems(h: AddHandlers): AddItem[] {
  const all: (AddItem | null)[] = [
    h.files
      ? {
          key: 'files',
          label: 'Files',
          title: 'Add files',
          description: 'Any file from this device',
          icon: 'document-solid' as IconSource,
          kind: 'files',
          shortcut: 'F',
          onSelect: h.files,
        }
      : null,
    h.media
      ? {
          key: 'media',
          label: 'Media',
          title: 'Photos and video',
          description: 'From your library',
          icon: 'image-solid' as IconSource,
          kind: 'media',
          shortcut: 'P',
          onSelect: h.media,
        }
      : null,
    h.voice
      ? {
          key: 'voice',
          label: 'Voice',
          title: 'Record a voice memo',
          description: 'Talk, and it is written down',
          icon: 'mic-solid' as IconSource,
          kind: 'voice',
          shortcut: 'M',
          onSelect: h.voice,
        }
      : null,
    h.video
      ? {
          key: 'video',
          label: 'Video',
          title: 'Record a video',
          description: 'With the camera',
          icon: 'video-solid' as IconSource,
          kind: 'video',
          shortcut: 'V',
          onSelect: h.video,
        }
      : null,
    h.gif
      ? {
          key: 'gif',
          label: 'GIF',
          title: 'GIF',
          description: 'Find one to send',
          icon: 'gif-solid' as IconSource,
          kind: 'gif',
          shortcut: 'G',
          onSelect: h.gif,
        }
      : null,
  ];
  return all.filter((x): x is AddItem => !!x);
}

/** The tile colours of each kind: a soft background and the glyph's colour, for a dark and a light screen. */
export function addTint(
  kind: AddKind | undefined,
  scheme: 'dark' | 'light',
): { bg: string; fg: string; dashed?: boolean } {
  const dark = scheme === 'dark';
  switch (kind) {
    case 'files':
      return dark ? { bg: 'rgba(120,170,255,0.16)', fg: '#9cc0ff' } : { bg: 'rgba(60,120,230,0.12)', fg: '#2f6fd6' };
    case 'media':
      return dark ? { bg: 'rgba(79,209,165,0.16)', fg: '#7fe3bf' } : { bg: 'rgba(30,160,115,0.12)', fg: '#16855f' };
    case 'voice':
      return dark ? { bg: 'rgba(255,90,106,0.16)', fg: '#ff8f9a' } : { bg: 'rgba(225,50,70,0.11)', fg: '#d0303f' };
    case 'gif':
      return dark ? { bg: 'rgba(255,196,80,0.16)', fg: '#ffd27a' } : { bg: 'rgba(220,150,20,0.14)', fg: '#a86b00' };
    case 'video':
      return dark ? { bg: 'rgba(139,108,255,0.18)', fg: '#c9bbff' } : { bg: 'rgba(110,80,230,0.12)', fg: '#5b3fd1' };
    case 'space':
      return dark
        ? { bg: 'transparent', fg: '#9a93ad', dashed: true }
        : { bg: 'transparent', fg: '#6b6478', dashed: true };
    default:
      return dark ? { bg: 'rgba(255,255,255,0.08)', fg: '#d9d6e2' } : { bg: 'rgba(0,0,0,0.06)', fg: '#3a3744' };
  }
}

/** The item a typed letter picks, if any (case does not matter; a disabled item is never picked). */
export function itemForKey<T extends Pick<AddItem, 'shortcut' | 'disabled'>>(items: T[], key: string): T | undefined {
  if (!key || key.length !== 1) return undefined;
  const k = key.toLowerCase();
  return items.find((it) => !it.disabled && it.shortcut?.toLowerCase() === k);
}

/** Where the button is, in window coordinates. */
export interface AddAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const STACK_EDGE = 8;
export const STACK_CARD = 72;
export const STACK_GAP = 8;
export const STACK_ROW = 44;
export const STACK_ROW_GAP = 6;
export const STACK_LIST_WIDTH = 184;
/** Narrower than this (a phone), the stack is always the list. */
export const STACK_GRID_MIN_SCREEN = 480;

export interface StackPlace {
  mode: 'grid' | 'list';
  /** Where each card lands, top-left, in window coordinates, in the items' order. */
  cards: { left: number; top: number; width: number; height: number }[];
}

export interface StackRoom {
  /** The window. */
  screen: { width: number; height: number };
  /** Space at the top of the window the stack must not cover (a header, a reply banner). Default 0. */
  reserveTop?: number;
  /** Force one arrangement. Default `auto`: the grid when it fits above the button, else the list. */
  layout?: 'auto' | 'grid' | 'list';
  /** Cards per row of the grid. Default 3. */
  columns?: number;
}

/**
 * Where the fan-out stack puts its cards: a grid above the button, right-aligned to it, where there is room; a
 * straight column of rows on a small screen or when something sits above. Kept inside the window either way.
 */
export function stackPlace(count: number, anchor: AddAnchor, room: StackRoom): StackPlace {
  const n = Math.max(0, Math.floor(count) || 0);
  const { screen } = room;
  const top0 = STACK_EDGE + Math.max(0, room.reserveTop ?? 0);
  const right = anchor.x + anchor.width; // the stack's right edge lines up with the button's
  const above = anchor.y - STACK_GAP; // the cards end just above the button
  const cols = Math.max(1, Math.min(room.columns ?? 3, n || 1));
  const rows = Math.ceil(n / cols);
  const gridW = cols * STACK_CARD + (cols - 1) * STACK_GAP;
  const gridH = rows * STACK_CARD + Math.max(0, rows - 1) * STACK_GAP;
  const fitsGrid =
    gridW <= screen.width - 2 * STACK_EDGE && above - gridH >= top0 && screen.width >= STACK_GRID_MIN_SCREEN;
  const mode = room.layout === 'grid' ? 'grid' : room.layout === 'list' ? 'list' : fitsGrid ? 'grid' : 'list';
  const clampLeft = (left: number, w: number) => Math.max(STACK_EDGE, Math.min(screen.width - STACK_EDGE - w, left));
  if (mode === 'grid') {
    const left0 = clampLeft(right - gridW, gridW);
    const gridTop = Math.max(top0, above - gridH);
    return {
      mode,
      cards: Array.from({ length: n }, (_, i) => ({
        left: left0 + (i % cols) * (STACK_CARD + STACK_GAP),
        top: gridTop + Math.floor(i / cols) * (STACK_CARD + STACK_GAP),
        width: STACK_CARD,
        height: STACK_CARD,
      })),
    };
  }
  const w = Math.min(STACK_LIST_WIDTH, screen.width - 2 * STACK_EDGE);
  const listH = n * STACK_ROW + Math.max(0, n - 1) * STACK_ROW_GAP;
  const left = clampLeft(right - w, w);
  // The first item sits furthest from the button, as in the grid; with no room above, the column starts at the top.
  const listTop = Math.max(top0, above - listH);
  return {
    mode,
    cards: Array.from({ length: n }, (_, i) => ({
      left,
      top: listTop + i * (STACK_ROW + STACK_ROW_GAP),
      width: w,
      height: STACK_ROW,
    })),
  };
}

/** The tilt each card starts at, folded in the stack, before it fans out: small, alternating, the same every time. */
export function stackTilt(i: number): number {
  const tilts = [-8, 6, -4, 9, -10, 4, -6, 7];
  return tilts[((i % tilts.length) + tilts.length) % tilts.length]!;
}

/** Where the familiar menu goes: above the button, its right edge on the button's, kept inside the window. */
export function popoverPlace(
  anchor: AddAnchor,
  size: { width: number; height: number },
  screen: { width: number; height: number },
): { left: number; top: number; above: boolean } {
  const left = Math.max(
    STACK_EDGE,
    Math.min(screen.width - STACK_EDGE - size.width, anchor.x + anchor.width - size.width),
  );
  const upTop = anchor.y - 6 - size.height;
  if (upTop >= STACK_EDGE) return { left, top: upTop, above: true };
  const downTop = anchor.y + anchor.height + 6;
  return { left, top: Math.max(STACK_EDGE, Math.min(downTop, screen.height - STACK_EDGE - size.height)), above: false };
}
