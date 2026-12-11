/**
 * A name typed by hand as the yes to an act that is hard to take back: friction on purpose.
 *
 * The name to type stands above the field, in a frame of its own, and stays there while the keyboard is up. The
 * field itself is empty: a grey example inside it reads as something the phone filled in. Heard 2026-12-11: "I get
 * this, like, weird autofill example ... I think book was capitalized, and so I'm going to type it the way I think
 * I saw it." So also: capitals and spaces do not count (confirmName.ts), the line under the field says so before
 * the first letter, and the phone's own corrections are off.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Icon, Text, TextField, useTheme } from 'pearkit';
import type { IconName } from 'pearkit';
import { sameName, typedSoFar } from './confirmName';

export interface TypeToConfirmProps {
  /** The name to type. */
  name: string;
  value: string;
  onChangeText: (text: string) => void;
  /** What the typing confirms, as a short line above the name. Default "Type this name to confirm". */
  ask?: string;
  disabled?: boolean;
  /** On the field itself. */
  testID?: string;
}

export function TypeToConfirm({ name, value, onChangeText, ask = 'Type this name to confirm', disabled, testID }: TypeToConfirmProps) {
  const theme = useTheme();
  const far = typedSoFar(value, name);
  const done = sameName(value, name);
  return (
    <View className="gap-1.5">
      <Text variant="caption" tone="muted" style={{ fontWeight: '600' }}>
        {ask}
      </Text>
      <View className="self-start rounded-md border border-overlay/20 bg-overlay/[0.06] px-2.5 py-1" testID={testID ? `${testID}-name` : undefined}>
        <Text variant="body-lg" selectable={false} style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontWeight: '800' } as never}>
          {name}
        </Text>
      </View>
      <TextField
        value={value}
        onChangeText={onChangeText}
        accessibilityLabel={`${ask}: ${name}`}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        disabled={disabled}
        trailing={done ? <Icon name={'check-circle-solid' as IconName} size={18} color={theme.colors.success} emboss={false} /> : undefined}
        testID={testID}
      />
      <Text variant="micro" tone={far === 'different' ? 'danger' : 'subtle'} style={done ? { color: theme.colors.success, fontWeight: '700' } : undefined} testID={testID ? `${testID}-says` : undefined}>
        {done ? 'That is the one.' : far === 'different' ? 'Not that name. Capitals and spaces do not matter.' : 'Capitals and spaces do not matter.'}
      </Text>
    </View>
  );
}
