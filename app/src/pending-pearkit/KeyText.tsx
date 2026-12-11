/**
 * A key drawn so a person can compare it with another screen: its start, three dots, its end, in fixed-width
 * letters (keyEnds.ts has the rule and why both ends). `struck` is a key that no longer counts.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { Text as RNText } from 'react-native';
import { useTheme } from 'pearkit';
import { keyEnds } from './keyEnds';

export interface KeyTextProps {
  /** The key, with or without its kind in front ("bip340:…"). */
  value: string | null | undefined;
  /** Characters shown from each end. Default 6. */
  each?: number;
  /** A key that no longer counts: crossed out and dim. */
  struck?: boolean;
  /** Letter size in px. Default 14. */
  size?: number;
  testID?: string;
}

export function KeyText({ value, each = 6, struck, size = 14, testID }: KeyTextProps) {
  const theme = useTheme();
  const { start, end } = keyEnds(value, each);
  if (!start) return null;
  const colour = struck ? theme.colors['subtle'] : theme.colors.foreground;
  return (
    <RNText
      testID={testID}
      accessibilityLabel={end ? `key starting ${start}, ending ${end}` : `key ${start}`}
      style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: size, lineHeight: size + 6, fontWeight: struck ? '500' : '700', color: colour, textDecorationLine: struck ? 'line-through' : 'none', letterSpacing: 0.3 }}
    >
      {start}
      {end ? <RNText style={{ opacity: 0.55, letterSpacing: 0, textDecorationLine: 'none' }}>{'…'}</RNText> : null}
      {end}
    </RNText>
  );
}
