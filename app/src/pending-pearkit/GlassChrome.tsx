/**
 * The glass pieces that float over a page: a round button, a pill of tabs with the lens under the chosen one, and a
 * pill to put a title in. The same glass as the dock (GlassDock) and the message field, cut into pieces that can be
 * placed anywhere, so a page's top bar and its dock are made of one thing.
 *
 * Guy, 2026-12-27 (debug notes 21-36-20 and 21-37-58): "the back button ... up here in the top bar in the top left,
 * the same size as that title bar. Basically, the exact same style is on the dock"; "The dock should float, as well
 * as the title. It should float over top of the stuff."
 *
 * Staged for PearKit: these are GlassDock's shapes without its travelling button. A candidate to replace it.
 */
import React, { useState } from 'react';
import { GLASS_EASE, GLASS_GEL } from './glass';

const press = (down: boolean): React.CSSProperties => ({ transform: down ? 'scale(1.08)' : 'scale(1)', transition: `transform .3s ${GLASS_GEL}` });
const plain: React.CSSProperties = { background: 'none', border: 0, padding: 0, margin: 0, cursor: 'pointer', WebkitTapHighlightColor: 'transparent', font: 'inherit', color: 'inherit' };

/** The raised glass a chosen tab stands on; also the look of a button that sits inside a bar as a dock item does. */
export const GLASS_LENS: React.CSSProperties = {
  background: 'linear-gradient(180deg, rgba(255,255,255,.13), rgba(255,255,255,.04))',
  boxShadow: 'inset 1px 1.2px .5px rgba(255,255,255,.22), inset -.5px -1px 1px rgba(0,0,0,.35), 0 3px 8px -2px rgba(0,0,0,.45)',
};

export interface GlassCircleProps {
  /** Width and height. Default 58, the title bar's height. */
  size?: number;
  label: string;
  /** Pressed: with where the button stands on the screen, for a menu that hangs from it. */
  onPress: (at: DOMRect) => void;
  children: React.ReactNode;
  testID?: string;
  /** No glass of its own: it stands inside a bar, on a lens, the way a dock's item does. */
  inside?: boolean;
  /** A press does not take the writing field's focus: for a button that is only there while the field is written in. */
  keepFocus?: boolean;
  style?: React.CSSProperties;
}

/** A round glass button: Back, Add. */
export function GlassCircle({ size = 58, label, onPress, children, testID, inside, keepFocus, style }: GlassCircleProps) {
  const [down, setDown] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testID}
      onClick={(e) => onPress(e.currentTarget.getBoundingClientRect())}
      onMouseDown={keepFocus ? (e) => e.preventDefault() : undefined}
      onPointerDown={() => setDown(true)}
      onPointerUp={() => setDown(false)}
      onPointerLeave={() => setDown(false)}
      className={inside ? undefined : 'rkc-glass-surface'}
      style={{ ...plain, width: size, height: size, borderRadius: size / 2, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', ...(inside ? GLASS_LENS : null), ...press(down), ...style }}
    >
      {children}
    </button>
  );
}

export interface GlassTab {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** Words beside the icon (a segmented strip). */
  text?: string;
  /** A place kept empty: something else stands there (a button over the middle of the pill). */
  blank?: boolean;
}

export interface GlassTabsProps {
  tabs: GlassTab[];
  value: string;
  onChange: (key: string) => void;
  /** Default 62, the dock's. */
  height?: number;
  /** The width of one place; without it the pill fills what it is given. */
  slot?: number;
  /** What a test finds a tab by: `<prefix>-<key>`. Default `glass-tab`. */
  testPrefix?: string;
  style?: React.CSSProperties;
}

/** A pill of places with the lens under the chosen one. */
export function GlassTabs({ tabs, value, onChange, height = 62, slot, testPrefix = 'glass-tab', style }: GlassTabsProps) {
  const P = height >= 56 ? 6 : 4;
  const at = tabs.findIndex((t) => t.key === value);
  const n = Math.max(1, tabs.length);
  return (
    <div role="tablist" className="rkc-glass-surface" style={{ height, borderRadius: height / 2, display: 'flex', padding: `0 ${P}px`, width: slot ? slot * n + 2 * P : undefined, flexShrink: 0, ...style }}>
      <div
        aria-hidden
        style={{
          position: 'absolute', top: P, bottom: P, borderRadius: height, ...GLASS_LENS,
          left: `calc(${P}px + (100% - ${2 * P}px) * ${Math.max(0, at)} / ${n})`, width: `calc((100% - ${2 * P}px) / ${n})`,
          opacity: at < 0 ? 0 : 1,
          transition: `left .5s ${GLASS_GEL}, opacity .25s ${GLASS_EASE}`,
        }}
      />
      {tabs.map((t) => t.blank ? <span key={t.key} style={{ flex: 1 }} /> : (
        <button key={t.key} type="button" role="tab" aria-selected={t.key === value} aria-label={t.label} data-testid={`${testPrefix}-${t.key}`} onClick={() => onChange(t.key)} style={{ ...plain, flex: 1, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, position: 'relative' }}>
          {t.icon}
          {t.text ? <span style={{ fontWeight: 600, fontSize: 14.5, lineHeight: '18px', color: t.key === value ? 'rgba(255,255,255,.96)' : 'rgba(255,255,255,.62)', transition: `color .25s ${GLASS_EASE}` }}>{t.text}</span> : null}
        </button>
      ))}
    </div>
  );
}

export interface GlassPillProps {
  /** Default 58. */
  height?: number;
  /** Corner radius; default half the height (a pill). */
  radius?: number;
  children: React.ReactNode;
  testID?: string;
  style?: React.CSSProperties;
}

/** A glass bar to put a title and its buttons in. */
export function GlassPill({ height = 58, radius, children, testID, style }: GlassPillProps) {
  return (
    <div className="rkc-glass-surface" data-testid={testID} style={{ height, borderRadius: radius ?? height / 2, display: 'flex', alignItems: 'center', minWidth: 0, ...style }}>
      {children}
    </div>
  );
}

/** The part of a bar that is one button: the title, pressed anywhere. */
export function GlassTitleButton({ label, onPress, children, testID, style }: { label: string; onPress: () => void; children: React.ReactNode; testID?: string; style?: React.CSSProperties }) {
  const [down, setDown] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testID}
      onClick={onPress}
      onPointerDown={() => setDown(true)}
      onPointerUp={() => setDown(false)}
      onPointerLeave={() => setDown(false)}
      style={{ ...plain, minWidth: 0, textAlign: 'left', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignSelf: 'stretch', opacity: down ? 0.6 : 1, transition: `opacity .2s ${GLASS_EASE}`, ...style }}
    >
      {children}
    </button>
  );
}
