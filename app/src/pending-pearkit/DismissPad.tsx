/**
 * Dismiss: the small embossed pill on a row that sends an agent or a team out of a project, with the bold, filled
 * hand-wave (Guy, 2026-12-15: "I like the dismiss button and I would like a little hand wave except I want it to be an
 * icon in our filled, bold, monochrome, embossed style of pearkit. NOT an emoji ... a visible dismiss button as well so
 * I can quick tap remove"). The same pad as OptionsPad, a word beside the glyph; `icon` alone on a tight row.
 * A candidate for PearKit; PearKit primitives only.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, Text, cn } from 'pearkit';

export interface DismissPadProps {
  onPress: () => void;
  /** What a screen reader says: "Dismiss @library". */
  accessibilityLabel: string;
  /** The word beside the wave. Default "Dismiss"; `null` draws the wave alone. */
  label?: string | null;
  disabled?: boolean;
  testID?: string;
  className?: string;
}

const EMBOSS = 'inset 0px 1px 1.5px rgba(255,255,255,0.1), inset 0px -1px 1.5px rgba(0,0,0,0.22), 0px 1px 2px rgba(0,0,0,0.2)';

export function DismissPad({ onPress, accessibilityLabel, label = 'Dismiss', disabled, testID, className }: DismissPadProps) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={6} testID={testID} className={cn(Platform.OS === 'web' && !disabled && 'cursor-pointer', className)}>
      {({ pressed }) => (
        <View
          className={cn('h-7 flex-row items-center justify-center gap-1 rounded-full', label ? 'pl-2 pr-2.5' : 'w-7', pressed ? 'bg-overlay/[0.16]' : 'bg-overlay/[0.08]')}
          style={{ boxShadow: EMBOSS, opacity: disabled ? 0.4 : 1 } as never}
        >
          <Icon name={'hand-waving-solid' as never} size={14} tone="icon-strong" />
          {label ? <Text variant="micro" weight="semibold">{label}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}
