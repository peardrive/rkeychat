/**
 * The one solid glyph PearKit 0.4.0 does not have: Phosphor's chats-circle (fill), the dock's Chats place (Guy,
 * 2026-12-08: "the little talk icon ... two of those, one flipped the other direction, overlapping each other, like two
 * little chat bubbles responding to each other"), drawn the way PearKit's `Icon` draws its own (the same emboss).
 * users-three-solid, robot-solid and plus-solid are PearKit's icons now. Goes when PearKit's registry has
 * chats-circle-solid.
 */
import React, { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';
import { embossGradient, useTheme, type ColorToken } from 'pearkit';

export const GLYPHS = {
  'chats-circle-solid':
    'M232.07,186.76a80,80,0,0,0-62.5-114.17A80,80,0,1,0,23.93,138.76l-7.27,24.71a16,16,0,0,0,19.87,19.87l24.71-7.27a80.39,80.39,0,0,0,25.18,7.35,80,80,0,0,0,108.34,40.65l24.71,7.27a16,16,0,0,0,19.87-19.86Zm-16.25,1.47L224,216l-27.76-8.17a8,8,0,0,0-6,.63,64.05,64.05,0,0,1-85.87-24.88A79.93,79.93,0,0,0,174.7,89.71a64,64,0,0,1,41.75,92.48A8,8,0,0,0,215.82,188.23Z',
} as const;
export type GlyphName = keyof typeof GLYPHS;

export function Glyph({ name, size = 20, tone = 'icon-strong', emboss = true }: { name: GlyphName; size?: number; tone?: ColorToken; emboss?: boolean }) {
  const theme = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  const c = theme.colors[tone];
  const d = GLYPHS[name];
  const g = emboss ? embossGradient(c) : null;
  const lift = (0.6 * 256) / 24;
  return (
    <View style={{ width: size, height: size }} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 256 256" fill="none">
        {g ? (
          <Defs>
            <LinearGradient id={`pk-glyph-${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={g.top} />
              <Stop offset="1" stopColor={g.bottom} />
            </LinearGradient>
          </Defs>
        ) : null}
        {emboss ? (
          <G opacity={0.3} transform={`translate(0 ${lift})`}>
            <Path d={d} fill="#000000" />
          </G>
        ) : null}
        {emboss ? (
          <G opacity={0.22} transform={`translate(0 ${-lift})`}>
            <Path d={d} fill="#ffffff" />
          </G>
        ) : null}
        <Path d={d} fill={g ? `url(#pk-glyph-${id})` : c} />
      </Svg>
    </View>
  );
}
