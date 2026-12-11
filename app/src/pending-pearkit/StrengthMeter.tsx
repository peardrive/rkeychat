/**
 * How strong something is, in a few segments and one word: a verification, a password, a backup.
 *
 * `level` segments of `of` are filled, in the colour of the level (nothing: danger, low: warning, the top:
 * success), with the word beside it and one line under it that says why. The colour and the word change together,
 * so the meter reads without the line.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Text, useTheme, withAlpha } from 'pearkit';

export interface StrengthMeterProps {
  /** How many segments are filled, 0 to `of`. */
  level: number;
  /** Segments in all. Default 3. */
  of?: number;
  /** The word for this level: "weak", "strong". */
  word: string;
  /** One line under the meter: why it is this level. */
  why?: string;
  /** What is measured, before the word: "Verification". */
  label?: string;
  className?: string;
  testID?: string;
}

export function StrengthMeter({ level, of = 3, word, why, label, className, testID }: StrengthMeterProps) {
  const theme = useTheme();
  const n = Math.max(0, Math.min(of, Math.round(level)));
  const colour = n === 0 ? theme.colors.danger : n >= of ? theme.colors.success : theme.colors.warning;
  return (
    <View className={className} testID={testID} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: of, now: n, text: word }}>
      <View className="flex-row items-center justify-between gap-3">
        <Text variant="body-sm" style={{ fontWeight: '600' }}>
          {label ? `${label}: ` : ''}
          <Text variant="body-sm" style={{ fontWeight: '800', color: colour }}>
            {word}
          </Text>
        </Text>
        <View className="flex-row gap-1" style={{ width: 132 }}>
          {Array.from({ length: of }, (_, i) => (
            <View key={i} className="h-2 flex-1 rounded-full" style={{ backgroundColor: i < n ? colour : withAlpha(theme.colors.overlay, 0.18) }} />
          ))}
        </View>
      </View>
      {why ? (
        <Text variant="micro" tone="subtle" className="pt-1">
          {why}
        </Text>
      ) : null}
    </View>
  );
}
