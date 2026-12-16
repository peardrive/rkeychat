/**
 * The glass touch (Guy, 2026-12-16: "a little warp and shockwave — very subtle, not some big loud visual wave across
 * the screen, just a tiny one right on and immediately around the button — sort of to the same range as a larger drop
 * shadow ... I think it would be really cool if that animation actually was everywhere").
 *
 * One listener on the page answers a press on any button while the glass is on: it finds the button, reads its shape
 * (its corner radius; a button with none, or `data-glass-shape="circle"`, is a circle or a pill), and draws the answer
 * in a layer of its own over the page, so no button needs to know. The button itself is only ever moved through the
 * CSS `scale` property, which adds to whatever transform it already has.
 *
 * The look, picked 2026-12-16 from five (Guy: "shockwave was good"; Lens, Pond, Glint and Jelly were the others, in
 * docs/ROADMAP.md): the glass dips and swells back, and a thin ring that refracts the page (blurred, brightened,
 * through a ring-shaped mask) leaves its edge and dies within REACH px.
 * Too big a thing (a message, a long row) gets nothing: this is for buttons.
 */
import { useEffect } from 'react';

/** How far the ring travels past the edge: the reach of a larger drop shadow. */
const REACH = 16;
/** Taller than this is not a button. */
const MAX_H = 96;
const SELECTOR = 'button, [role="button"], [role="tab"], a[href]';

type Shape = { x: number; y: number; w: number; h: number; r: string };

function shapeOf(el: HTMLElement): Shape {
  const b = el.getBoundingClientRect();
  let r = getComputedStyle(el).borderRadius;
  if (el.dataset.glassShape === 'circle' || !r || r === '0px') r = `${Math.min(b.width, b.height) / 2}px`;
  return { x: b.left, y: b.top, w: b.width, h: b.height, r };
}

/** A layer at the button's place, `grow` px bigger on every side, in the same shape. */
function layer(s: Shape, grow: number, extra: Partial<CSSStyleDeclaration> = {}): HTMLDivElement {
  const d = document.createElement('div');
  Object.assign(d.style, {
    position: 'fixed', left: `${s.x - grow}px`, top: `${s.y - grow}px`, width: `${s.w + 2 * grow}px`, height: `${s.h + 2 * grow}px`,
    borderRadius: `calc(${s.r} + ${grow}px)`, pointerEvents: 'none', zIndex: '2147483000', boxSizing: 'border-box',
  }, extra);
  d.setAttribute('aria-hidden', 'true');
  d.dataset.glassPress = '1';
  document.body.appendChild(d);
  return d;
}

const done = (a: Animation, ...nodes: Element[]) => a.finished.then(() => nodes.forEach((n) => n.remove()), () => nodes.forEach((n) => n.remove()));
/** The button's own swell or squash, added to its transform. */
function bodyMove(el: HTMLElement, frames: Keyframe[], ms: number) {
  try {
    el.animate(frames, { duration: ms, easing: 'ease-out' });
  } catch {
    /* an old browser: the layer still answers */
  }
}

/** A ring of `width` px: the layer's padding box, the inside cut away (a mask that works in Safari too). */
const RING = (width: number): Partial<CSSStyleDeclaration> => {
  const mask = 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)';
  return {
    padding: `${width}px`,
    WebkitMask: mask, mask,
    WebkitMaskComposite: 'xor', maskComposite: 'exclude',
  } as Partial<CSSStyleDeclaration>;
};

function shockwave(el: HTMLElement, s: Shape) {
  bodyMove(el, [{ scale: '1' }, { scale: '.94', offset: 0.22 }, { scale: '1.05', offset: 0.55 }, { scale: '1' }], 460);
  // the warp: the page seen through a thin ring is blurred and brightened, which reads as the glass bending it
  const ring = layer(s, 0, {
    ...RING(5),
    backdropFilter: 'blur(2.5px) brightness(1.35) saturate(1.6)',
    background: 'linear-gradient(165deg, rgba(255,255,255,.22), rgba(255,255,255,.05))',
  } as Partial<CSSStyleDeclaration>);
  (ring.style as unknown as { webkitBackdropFilter: string }).webkitBackdropFilter = 'blur(2.5px) brightness(1.35) saturate(1.6)';
  // grown, not scaled, so the ring keeps its thickness all the way round on a wide button
  const at = (g: number) => ({ left: `${s.x - g}px`, top: `${s.y - g}px`, width: `${s.w + 2 * g}px`, height: `${s.h + 2 * g}px`, borderRadius: `calc(${s.r} + ${g}px)` });
  const a = ring.animate(
    [
      { ...at(0), opacity: 0.95 },
      { ...at(REACH), opacity: 0 },
    ],
    { duration: 520, easing: 'cubic-bezier(.15,.7,.3,1)', delay: 60, fill: 'backwards' },
  );
  done(a, ring);
}

/** While `on`, every press on a button of the page is answered with the shockwave. */
export function useGlassPress(on: boolean) {
  useEffect(() => {
    if (!on || typeof document === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    const onDown = (e: PointerEvent) => {
      if (e.button > 0) return;
      const el = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
      if (!el || el.closest('[data-glass-press-off]') || el.getAttribute('aria-disabled') === 'true' || (el as HTMLButtonElement).disabled) return;
      const s = shapeOf(el);
      if (!s.w || s.h > MAX_H) return;
      shockwave(el, s);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.querySelectorAll('[data-glass-press]').forEach((n) => n.remove());
    };
  }, [on]);
}
