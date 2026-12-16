// Staged from PearKit feat/chat-composer (be25042b, src/icons/AddFanIcon.tsx) unchanged but for its imports, until rKeyChat
// moves to that branch (Guy, 2026-12-16: "we created a new little button ... a three card fanned out with little plus
// button ... I want to use that same component and make that the universal thing for adding attachments").
import React, { useId } from 'react';
import Svg, { Circle, Defs, G, Mask, Path, Rect } from 'react-native-svg';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../../../pearkit--projects-shell/src/theme/ThemeProvider';
import type { ColorToken } from '../../../../pearkit--projects-shell/src/theme/tokens';

/**
 * The add button's icon, "the fan, with a plus" (A1b, the owner, 2026-12-09): a small bold plus, then three cards
 * fanned (a microphone back-left, a picture in front, a player back-right), each card's picture cut out of it.
 * "Add", then what you can add.
 *
 * It is wide (a 36 × 24 box, 1.5 times as wide as tall) and drawn with masks, which the icon registry's square,
 * plain-path icons cannot hold, so it is its own piece. `AddStack` and `AddMenu` use it by default.
 */
export interface AddFanIconProps {
  /** Height in px; the width is 1.5 times it. Default 20. */
  size?: number;
  tone?: ColorToken;
  /** Any colour; wins over `tone`. */
  color?: string;
  /**
   * The colour version (A1c): each card tinted, the microphone warm, the player violet, the picture green. The tints
   * are mostly the text colour, so they stay clear on any background.
   */
  tinted?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** The cards' tints, mixed 38% into the ink (A1c). */
const TINT = { mic: '#ff8a6b', play: '#a78bfa', picture: '#5fd4c0' } as const;

/** `a` with `k` of `b` mixed in (hex colours); `a` unchanged if either cannot be read. */
function mixHex(a: string, b: string, k: number): string {
  const p = (c: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()) ?? /^#?([0-9a-f]{3})$/i.exec(c.trim());
    if (!m) return null;
    const h = m[1]!.length === 3 ? m[1]!.replace(/./g, (x) => x + x) : m[1]!;
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const x = p(a);
  const y = p(b);
  if (!x || !y) return a;
  return `#${x
    .map((v, i) =>
      Math.round(v + (y[i]! - v) * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

// The geometry, as drawn in the mockup (absolute coordinates in the 36 × 24 box).
const BACK_LEFT = 'translate(9.84 6.62) rotate(-13 4.56 6.08) scale(0.76)';
const BACK_RIGHT = 'translate(25.04 6.62) rotate(13 4.56 6.08) scale(0.76)';
const FRONT = 'translate(16.48 4.64) rotate(0 5.52 7.36) scale(0.92)';

/** A card's outline (12 × 16, radius 2.6) in its own units. */
function Card({
  transform,
  fill,
  stroke,
  strokeWidth,
}: {
  transform: string;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}) {
  return (
    <Rect transform={transform} width={12} height={16} rx={2.6} fill={fill} stroke={stroke} strokeWidth={strokeWidth} />
  );
}

export function AddFanIcon({ size = 20, tone = 'icon', color, tinted, accessibilityLabel, style }: AddFanIconProps) {
  const theme = useTheme();
  const ink = color ?? theme.colors[tone];
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const m = (n: number) => `pk-addfan-${id}-${n}`;
  const fill = (hue: keyof typeof TINT) => (tinted ? mixHex(ink, TINT[hue], 0.38) : ink);
  const box = { maskUnits: 'userSpaceOnUse' as const, x: '0', y: '0', width: '36', height: '24' };
  return (
    <View
      style={[{ width: size * 1.5, height: size }, style]}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
      importantForAccessibility={accessibilityLabel ? 'yes' : 'no-hide-descendants'}
      pointerEvents="none"
    >
      <Svg width={size * 1.5} height={size} viewBox="0 0 36 24" fill="none">
        <Defs>
          {/* The back-left card: its microphone cut out, and the two cards in front of it cut away with a gap. */}
          <Mask id={m(0)} {...box}>
            <Rect width={36} height={24} fill="#fff" />
            <G transform={BACK_LEFT} fill="#000" stroke="#000">
              <Rect x={3.5} y={2.2} width={5} height={8.2} rx={2.5} />
              <Path d="M2.1 8.1a3.9 3.9 0 0 0 7.8 0" fill="none" strokeWidth={1.7} strokeLinecap="round" />
              <Path d="M6 12.2v1.9" fill="none" strokeWidth={1.7} strokeLinecap="round" />
            </G>
            <Card transform={BACK_RIGHT} fill="#000" stroke="#000" strokeWidth={3.42} />
            <Card transform={FRONT} fill="#000" stroke="#000" strokeWidth={2.83} />
          </Mask>
          {/* The back-right card: its play mark cut out, and the front card cut away with a gap. */}
          <Mask id={m(1)} {...box}>
            <Rect width={36} height={24} fill="#fff" />
            <G transform={BACK_RIGHT} fill="#000" stroke="#000">
              <Path d="M3.9 3.6 9.6 8l-5.7 4.4z" strokeWidth={1.6} strokeLinejoin="round" />
            </G>
            <Card transform={FRONT} fill="#000" stroke="#000" strokeWidth={2.83} />
          </Mask>
          {/* The front card: its picture cut out. */}
          <Mask id={m(2)} {...box}>
            <Rect width={36} height={24} fill="#fff" />
            <G transform={FRONT} fill="#000" stroke="#000">
              <Circle cx={4} cy={4.7} r={1.75} />
              <Path d="M1.6 13.6 5.1 8.7l2.3 2.6 1.5-1.6 1.6 3.9z" strokeWidth={0.8} strokeLinejoin="round" />
            </G>
          </Mask>
        </Defs>
        <G mask={`url(#${m(0)})`}>
          <Card transform={BACK_LEFT} fill={fill('mic')} />
        </G>
        <G mask={`url(#${m(1)})`}>
          <Card transform={BACK_RIGHT} fill={fill('play')} />
        </G>
        <G mask={`url(#${m(2)})`}>
          <Card transform={FRONT} fill={fill('picture')} />
        </G>
        <Path d="M3.9 9.1v5.8M1 12h5.8" fill="none" stroke={ink} strokeWidth={2.3} strokeLinecap="round" />
      </Svg>
    </View>
  );
}
