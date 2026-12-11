/**
 * The part of the screen a window may use: below the phone's top zone (the status bar, the island), above its home
 * bar, and above the on-screen keyboard while one is up.
 *
 * Heard 2026-12-11, about a dialog on a phone: "this is way up underneath the header. I can't actually see the X and
 * the title ... it's not properly sitting inside the screen space", and about a field in it: "the keyboard is
 * covering up where I'm typing ... this should just squeeze up above the keyboard. It should never go over top of
 * the content." One rule, read in one place, for every window that opens over the page (Dialog, KeyboardSheet).
 *
 * `fitRoom` is the arithmetic, pure and tested. `useScreenFit` reads the numbers in a browser: the safe areas from
 * the page's own `env(safe-area-inset-*)` (measured on a probe, since a script cannot read them directly), and the
 * visual viewport: the part of the page that is really on the glass. A phone's browser shrinks it for the keyboard
 * and, in some versions, leaves it shifted down the page after the keyboard goes (`offset`): a window placed by the
 * page alone then sits under the top of the screen. So a window is placed in the visual viewport, never in the page.
 * Elsewhere all are 0.
 *
 * Staged here until it moves into PearKit.
 */
import { useEffect, useState } from 'react';

/** Only a browser page has these edges to read (a native screen gets them from its own safe-area tools). */
const inPage = () => typeof window !== 'undefined' && typeof document !== 'undefined';

export interface ScreenEdges {
  /** The phone's top zone, in px. */
  top: number;
  /** The phone's home bar, in px. */
  bottom: number;
  /** How much of the window's foot the keyboard covers, in px. 0 when none is up. */
  keyboard: number;
  /** The page's height, in px. */
  height: number;
  /** Where the visible part of the page starts, in px from the page's top. 0 nearly always. */
  offset: number;
  /** The height of the visible part of the page, in px. The page's height when nothing covers it. */
  visible: number;
}

export interface Room {
  /** Where the frame the window stands in starts, in px from the page's top. */
  top: number;
  /** That frame's height: the visible part of the page. */
  frame: number;
  /** Space kept free above the window, inside the frame. */
  padTop: number;
  /** Space kept free under it, inside the frame: the home bar, or only air while a keyboard is up. */
  padBottom: number;
  /** The most height the window may take. */
  maxHeight: number;
  /** Is a keyboard up? */
  typing: boolean;
}

/** A keyboard is taken as up from this many px: a browser's own bars moving are less. */
export const KEYBOARD_FROM = 80;

/**
 * Where a window may stand. `gap` is the air kept around it (above the top zone's edge, and above the keyboard);
 * `least` is the height it is never squeezed under, so a tiny screen still shows a row to scroll.
 */
export function fitRoom(e: ScreenEdges, { gap = 12, least = 200 }: { gap?: number; least?: number } = {}): Room {
  const typing = e.keyboard >= KEYBOARD_FROM;
  const frame = e.visible > 0 ? e.visible : e.height;
  const top = Math.max(0, e.offset);
  // the top zone is measured from the page's top: what the frame's own start already passed is not kept twice
  const padTop = Math.max(0, e.top - top) + gap;
  // the keyboard is already outside the frame; the home bar is under the keyboard while one is up
  const padBottom = typing ? gap : Math.max(0, e.bottom) + gap;
  return { top, frame, padTop, padBottom, maxHeight: Math.max(least, Math.round(frame - padTop - padBottom)), typing };
}

type Safe = { top: number; bottom: number };

/** The CSS safe areas in px, read from a probe element (a script has no other way to them). */
function readSafe(): Safe {
  if (typeof document === 'undefined' || !document.body) return { top: 0, bottom: 0 };
  try {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
    document.body.appendChild(el);
    const cs = getComputedStyle(el);
    const safe = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
    el.remove();
    return safe;
  } catch {
    return { top: 0, bottom: 0 };
  }
}

function readEdges(): ScreenEdges {
  if (!inPage()) return { top: 0, bottom: 0, keyboard: 0, height: 0, offset: 0, visible: 0 };
  const vv = window.visualViewport;
  const safe = readSafe();
  const height = window.innerHeight;
  if (!vv) return { ...safe, keyboard: 0, height, offset: 0, visible: height };
  const offset = Math.max(0, Math.round(vv.offsetTop));
  const visible = Math.round(vv.height);
  return { ...safe, keyboard: Math.max(0, height - visible - offset), height, offset, visible };
}

const same = (a: ScreenEdges, b: ScreenEdges) =>
  a.top === b.top && a.bottom === b.bottom && a.keyboard === b.keyboard && a.height === b.height && a.offset === b.offset && a.visible === b.visible;

/** The same numbers in one line of words, for a debug note's header: what the screen was, said by the page. */
export function screenWords(): string {
  if (!inPage()) return '';
  const e = readEdges();
  const alone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return `page ${window.innerWidth}×${e.height}, visible ${e.visible} from ${e.offset}, screen ${window.screen?.width}×${window.screen?.height}, top zone ${e.top}, home bar ${e.bottom}, keyboard ${e.keyboard}, ${alone ? 'opened from the home screen' : 'in a browser tab'}`;
}

/** The screen's edges now, followed while `active` (a closed window listens to nothing). */
export function useScreenFit(active = true): ScreenEdges {
  const [edges, setEdges] = useState<ScreenEdges>(readEdges);
  useEffect(() => {
    if (!active || !inPage()) return;
    const read = () => setEdges((was) => {
      const now = readEdges();
      return same(was, now) ? was : now;
    });
    read();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', read);
    vv?.addEventListener('scroll', read);
    window.addEventListener('resize', read);
    window.addEventListener('orientationchange', read);
    return () => {
      vv?.removeEventListener('resize', read);
      vv?.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
      window.removeEventListener('orientationchange', read);
    };
  }, [active]);
  return edges;
}

/**
 * Bring the field that has the keyboard into the middle of its scrolling box, without moving the page (a browser's
 * own "scroll into view" moves the whole page on a phone, and takes the window's title with it).
 */
export function showFieldIn(box: HTMLElement | null | undefined, field: Element | null | undefined) {
  if (!box || !field || !box.contains(field)) return;
  const f = field.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  if (f.top >= b.top + 8 && f.bottom <= b.bottom - 8) return;
  box.scrollTop += f.top - b.top - Math.max(8, (b.height - f.height) / 2);
}
