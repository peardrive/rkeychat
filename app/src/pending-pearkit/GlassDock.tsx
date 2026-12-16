/**
 * The glass dock (Guy, 2026-12-16, on the phone: "keep the dock right there ... have it change into where the chat
 * icon moves to the left. Then on the left side, we have one circle button, and it's the back button to the main. And
 * on the right side we have a 3-button dock, and it's the 3 tabs we now have up top").
 *
 * One piece with three shapes of itself:
 *  - `home`: one wide pill, the four places (the bell, the chats, peers, you);
 *  - `conversation`: a circle on the left, the way back, and a pill on the right with the conversation's three tabs;
 *  - `back`: the circle alone (a profile), the pill drawn back into it.
 * Picked 2026-12-16, the slide ("I like the slide option for the animation"): the pill's left end makes room and the
 * circle grows out from behind it while the chats icon travels left and turns into the arrow; Back runs it the other
 * way, the circle sliding back in behind the pill. (The gooey droplet that was option 1 is in docs/ROADMAP.md.)
 * A press on any of it is answered by the glass touch (GlassPress.tsx). It stays while the keyboard is up ("I want
 * to be able to easily navigate away, or maybe even go to files ... the dock needs to be there").
 */
import React, { useState } from 'react';
import { GLASS_EASE, GLASS_GEL } from './glass';

export type GlassDockMode = 'home' | 'conversation' | 'back';
export interface GlassDockItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
}
export interface GlassDockProps {
  mode: GlassDockMode;
  /** The four places. */
  items: GlassDockItem[];
  value: string;
  onChange: (key: string) => void;
  /** Which of the places travels into the circle and turns into the way back. */
  travels: string;
  /** The conversation's tabs. */
  tabs: GlassDockItem[];
  tab: string;
  onTab: (key: string) => void;
  onBack: () => void;
  /** The way back's arrow. */
  backIcon: React.ReactNode;
  /** Tucked away under the bottom edge. */
  hidden?: boolean;
  /** Height of the bar and of the circle. */
  height?: number;
  /** From the bottom of the page: a CSS length (the home bar's inset is the app's to add or not). */
  bottom?: string;
  /** Room left and right. */
  side?: number;
}

/** Where the dock sits: into the home bar's inset like iOS's own tab bar, or just over the keyboard. */
export const glassDockBottom = (keyboard: boolean) => (keyboard ? '8px' : 'max(10px, calc(env(safe-area-inset-bottom) - 12px))');
/** How much of the bottom of a page the dock covers, as a CSS length. */
export const glassDockSpace = (keyboard: boolean, height = 62) => `calc(${height + 8}px + ${glassDockBottom(keyboard)})`;

const TINT = 'rgb(40,43,37)';

export function GlassDock({ mode, items, value, onChange, travels, tabs, tab, onTab, onBack, backIcon, hidden, height = 62, bottom = glassDockBottom(false), side = 26 }: GlassDockProps) {
  const [pressBack, setPressBack] = useState(false);
  const H = height;
  const G = Math.round(H * 0.25); // the library's DROPLET_GAP: a quarter of the height
  const P = 6;
  const home = mode === 'home';
  const back = mode === 'back';
  const split = !home; // the circle stands on its own
  const L = `${H + G}px`; // where the pill starts once the circle is out

  // the pill: the whole bar at home; right of the circle in a conversation; melted into the circle on a profile
  const pillLeft = home ? '0px' : back ? '0px' : L;
  const pillRight = back ? `calc(100% - ${H}px)` : '0px';
  const homeIndex = Math.max(0, items.findIndex((i) => i.key === value));
  const tabIndex = Math.max(0, tabs.findIndex((t) => t.key === tab));
  const travelIndex = Math.max(0, items.findIndex((i) => i.key === travels));
  const lens = home
    ? { left: `calc(${P}px + (100% - ${2 * P}px) * ${homeIndex} / ${items.length})`, width: `calc((100% - ${2 * P}px) / ${items.length})`, opacity: 1 }
    : back
      ? { left: `${P}px`, width: `${H - 2 * P}px`, opacity: 0 }
      : { left: `calc(${L} + ${P}px + (100% - ${L} - ${2 * P}px) * ${tabIndex} / ${tabs.length})`, width: `calc((100% - ${L} - ${2 * P}px) / ${tabs.length})`, opacity: 1 };
  const travelLeft = home ? `calc(${P}px + (100% - ${2 * P}px) * ${travelIndex + 0.5} / ${items.length})` : `${H / 2}px`;

  const T_PILL = `left .62s ${GLASS_GEL}, right .62s ${GLASS_GEL}`;
  // out: grows from behind the pill's left end; back in: slides right behind the pill and shrinks, fading only at the
  // end, so it is seen going rather than blinking out
  const circleStyle: React.CSSProperties = {
    position: 'absolute', left: 0, top: 0, width: H, height: H, borderRadius: H / 2,
    transform: split ? 'translateX(0) scale(1)' : `translateX(${G + H * 0.45}px) scale(.55)`,
    opacity: split ? 1 : 0,
    transition: split
      ? `transform .5s ${GLASS_GEL} .06s, opacity .22s ${GLASS_EASE} .04s`
      : `transform .46s ${GLASS_EASE}, opacity .2s ${GLASS_EASE} .26s`,
  };
  const pillStyle: React.CSSProperties = { position: 'absolute', top: 0, height: H, left: pillLeft, right: pillRight, borderRadius: H / 2, transition: T_PILL };
  const layer: React.CSSProperties = { position: 'absolute', inset: 0 };
  const blur: React.CSSProperties = { WebkitBackdropFilter: 'blur(22px) saturate(1.8)', backdropFilter: 'blur(22px) saturate(1.8)' } as React.CSSProperties;
  const rim: React.CSSProperties = {
    background: 'linear-gradient(165deg, rgba(255,255,255,.14), rgba(255,255,255,.025) 38%, rgba(255,255,255,0) 60%, rgba(255,255,255,.05))',
    boxShadow: 'inset 1px 1.2px .5px rgba(255,255,255,.26), inset -.5px -1px 1px rgba(0,0,0,.42), 0 14px 30px -6px rgba(0,0,0,.55), 0 2px 6px rgba(0,0,0,.3)',
  };
  const swap = (on: boolean, delay = 0): React.CSSProperties => ({
    opacity: on ? 1 : 0,
    filter: on ? 'blur(0px)' : 'blur(4px)',
    transform: on ? 'translateY(0) scale(1)' : 'translateY(4px) scale(.86)',
    transition: `opacity .3s ${GLASS_EASE} ${on ? delay : 0}s, filter .3s ${GLASS_EASE} ${on ? delay : 0}s, transform .38s ${GLASS_EASE} ${on ? delay : 0}s`,
    pointerEvents: on ? 'auto' : 'none',
  });
  const slot: React.CSSProperties = { flex: 1, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', cursor: 'pointer', WebkitTapHighlightColor: 'transparent', background: 'none', border: 0, padding: 0 } as React.CSSProperties;

  return (
    <div
      data-testid="glass-dock"
      data-mode={mode}
      style={{
        position: 'absolute', left: side, right: side, height: H, zIndex: 50,
        bottom,
        transform: hidden ? 'translateY(calc(100% + 60px))' : 'translateY(0)',
        opacity: hidden ? 0 : 1,
        pointerEvents: hidden ? 'none' : 'auto',
        transition: `transform .42s ${GLASS_EASE}, opacity .3s ${GLASS_EASE}`,
      }}
    >
      {/* the page behind, blurred: one per shape */}
      <div style={layer} aria-hidden>
        <div style={{ ...circleStyle, ...blur }} />
        <div style={{ ...pillStyle, ...blur }} />
      </div>
      {/* the tint */}
      <div style={{ ...layer, opacity: 0.62 }} aria-hidden>
        <div style={{ ...circleStyle, background: TINT }} />
        <div style={{ ...pillStyle, background: TINT }} />
      </div>
      {/* rims and highlights */}
      <div style={layer} aria-hidden>
        <div style={{ ...circleStyle, ...rim }} />
        <div style={{ ...pillStyle, ...rim }} />
        {/* the lens under the chosen place */}
        <div
          style={{
            position: 'absolute', top: P, bottom: P, borderRadius: H, ...lens,
            background: 'linear-gradient(180deg, rgba(255,255,255,.13), rgba(255,255,255,.04))',
            boxShadow: 'inset 1px 1.2px .5px rgba(255,255,255,.22), inset -.5px -1px 1px rgba(0,0,0,.35), 0 3px 8px -2px rgba(0,0,0,.45)',
            transition: `left .5s ${GLASS_GEL}, width .36s ${GLASS_EASE}, opacity .25s ${GLASS_EASE}`,
          }}
        />
      </div>

      {/* the four places */}
      <div role="tablist" aria-hidden={!home} style={{ ...layer, display: 'flex', padding: `0 ${P}px` }}>
        {items.map((it, i) =>
          // the place that travels is drawn by the travelling button below; its slot only keeps the room
          i === travelIndex ? <span key={it.key} style={{ flex: 1 }} /> : (
          <button key={it.key} type="button" role="tab" aria-selected={it.key === value} aria-label={it.label} data-testid={`glass-dock-${it.key}`} onClick={() => onChange(it.key)} style={{ ...slot, ...swap(home, 0.12 + i * 0.03) }}>
            {it.icon}
            {it.badge ? <Badge n={it.badge} /> : null}
          </button>
          ),
        )}
      </div>
      {/* the conversation's tabs */}
      <div role="tablist" aria-hidden={mode !== 'conversation'} style={{ position: 'absolute', top: 0, bottom: 0, right: 0, left: L, display: 'flex', padding: `0 ${P}px`, pointerEvents: mode === 'conversation' ? 'auto' : 'none' }}>
        {tabs.map((t, i) => (
          <button key={t.key} type="button" role="tab" aria-selected={t.key === tab} aria-label={t.label} data-testid={`glass-tab-${t.key}`} onClick={() => onTab(t.key)} style={{ ...slot, ...swap(mode === 'conversation', 0.16 + i * 0.04) }}>
            {t.icon}
          </button>
        ))}
      </div>
      {/* the chats, which travel into the circle and become the way back */}
      <button
        type="button"
        role={home ? "tab" : undefined} aria-selected={home ? value === travels : undefined} aria-label={home ? items[travelIndex]?.label : "Back"}
        data-testid={home ? `glass-dock-${travels}` : 'glass-back'}
        data-glass-shape="circle"
        onClick={() => (home ? onChange(travels) : onBack())}
        onPointerDown={() => !home && setPressBack(true)}
        onPointerUp={() => setPressBack(false)}
        onPointerLeave={() => setPressBack(false)}
        style={{
          position: 'absolute', top: 0, height: H, width: H, left: travelLeft, marginLeft: -H / 2,
          display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 0, padding: 0, cursor: 'pointer',
          WebkitTapHighlightColor: 'transparent',
          transform: pressBack ? 'scale(1.08)' : 'scale(1)',
          transition: `left .6s ${GLASS_GEL}, transform .3s ${GLASS_GEL}`,
        } as React.CSSProperties}
      >
        <span style={{ position: 'absolute', display: 'flex', ...swap(home, 0.1) }}>{items[travelIndex]?.icon}</span>
        <span style={{ position: 'absolute', display: 'flex', ...swap(!home, 0.22) }}>{backIcon}</span>
      </button>
    </div>
  );
}

/** The count the way iOS draws it on an app icon (as the Dock's). */
function Badge({ n }: { n: number }) {
  const text = n > 99 ? '99+' : String(n);
  return (
    <span style={{ position: 'absolute', top: 9, left: '50%', marginLeft: 6, minWidth: 19, height: 19, padding: text.length > 1 ? '0 5px' : 0, borderRadius: 10, background: '#FF3B30', color: '#fff', font: '600 12.5px/19px system-ui, -apple-system, sans-serif', textAlign: 'center', boxSizing: 'border-box', pointerEvents: 'none' }}>
      {text}
    </span>
  );
}
