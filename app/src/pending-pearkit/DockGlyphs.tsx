/**
 * Staged here until rKeyChat moves to PearKit develop: two solid Phosphor glyphs the dock needs, drawn the way
 * PearKit's `Icon` draws its own (the same emboss). PearKit develop already has `users-three-solid`; `chats-circle-solid`
 * goes into its icon registry with the dock change. Then kit.ts takes the names and this file goes.
 *
 * Guy, 2026-12-08: the Projects place is "the little talk icon ... two of those, one flipped the other direction,
 * overlapping each other, like two little chat bubbles responding to each other" (Phosphor's chats-circle, fill),
 * and Peers is "the little peer multiple people icon" (Phosphor's users-three, fill). The Peers page's Agents
 * block: "a little robot icon that is aligned with that" (Phosphor's robot, fill; develop has it as robot-solid).
 */
import React, { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';
import { embossGradient, useTheme, type ColorToken } from 'pearkit';

export const GLYPHS = {
  'chats-circle-solid':
    'M232.07,186.76a80,80,0,0,0-62.5-114.17A80,80,0,1,0,23.93,138.76l-7.27,24.71a16,16,0,0,0,19.87,19.87l24.71-7.27a80.39,80.39,0,0,0,25.18,7.35,80,80,0,0,0,108.34,40.65l24.71,7.27a16,16,0,0,0,19.87-19.86Zm-16.25,1.47L224,216l-27.76-8.17a8,8,0,0,0-6,.63,64.05,64.05,0,0,1-85.87-24.88A79.93,79.93,0,0,0,174.7,89.71a64,64,0,0,1,41.75,92.48A8,8,0,0,0,215.82,188.23Z',
  'users-three-solid':
    'M64.12,147.8a4,4,0,0,1-4,4.2H16a8,8,0,0,1-7.8-6.17,8.35,8.35,0,0,1,1.62-6.93A67.79,67.79,0,0,1,37,117.51a40,40,0,1,1,66.46-35.8,3.94,3.94,0,0,1-2.27,4.18A64.08,64.08,0,0,0,64,144C64,145.28,64,146.54,64.12,147.8Zm182-8.91A67.76,67.76,0,0,0,219,117.51a40,40,0,1,0-66.46-35.8,3.94,3.94,0,0,0,2.27,4.18A64.08,64.08,0,0,1,192,144c0,1.28,0,2.54-.12,3.8a4,4,0,0,0,4,4.2H240a8,8,0,0,0,7.8-6.17A8.33,8.33,0,0,0,246.17,138.89Zm-89,43.18a48,48,0,1,0-58.37,0A72.13,72.13,0,0,0,65.07,212,8,8,0,0,0,72,224H184a8,8,0,0,0,6.93-12A72.15,72.15,0,0,0,157.19,182.07Z',
  'robot-solid':
    'M200,48H136V16a8,8,0,0,0-16,0V48H56A32,32,0,0,0,24,80V192a32,32,0,0,0,32,32H200a32,32,0,0,0,32-32V80A32,32,0,0,0,200,48ZM172,96a12,12,0,1,1-12,12A12,12,0,0,1,172,96ZM96,184H80a16,16,0,0,1,0-32H96ZM84,120a12,12,0,1,1,12-12A12,12,0,0,1,84,120Zm60,64H112V152h32Zm32,0H160V152h16a16,16,0,0,1,0,32Z',
  'plus-solid':
    'M228,128a12,12,0,0,1-12,12H140v76a12,12,0,0,1-24,0V140H40a12,12,0,0,1,0-24h76V40a12,12,0,0,1,24,0v76h76A12,12,0,0,1,228,128Z',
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
