/**
 * A warning a person must not read past: a red frame, a warning mark, one bold sentence, a few plain ones.
 *
 * CalloutBlock is an offer (primary or neutral). This is the opposite: it stands before an act that changes who
 * holds an account, lets a stranger's key in, or cannot be taken back by a press. One per screen, or it stops
 * meaning anything.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { View } from 'react-native';
import { Icon, Text, cn, useTheme, withAlpha } from 'pearkit';
import type { IconName } from 'pearkit';

export interface AlarmBlockProps {
  title: string;
  description?: string;
  /** `danger` red (the default), `warning` amber. */
  tone?: 'danger' | 'warning';
  icon?: IconName;
  children?: React.ReactNode;
  className?: string;
  testID?: string;
}

export function AlarmBlock({ title, description, tone = 'danger', icon = 'warning-solid' as IconName, children, className, testID }: AlarmBlockProps) {
  const theme = useTheme();
  const colour = tone === 'warning' ? theme.colors.warning : theme.colors.danger;
  return (
    <View className={cn('flex-row items-start gap-2.5 rounded-card border p-3', className)} style={{ borderColor: withAlpha(colour, 0.7), backgroundColor: withAlpha(colour, 0.1) }} testID={testID} accessibilityRole="alert">
      <View className="pt-0.5">
        <Icon name={icon} size={18} color={colour} emboss={false} />
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <Text variant="body-sm" style={{ fontWeight: '700' }}>
          {title}
        </Text>
        {description ? (
          <Text variant="caption" tone="muted" className="leading-4">
            {description}
          </Text>
        ) : null}
        {children}
      </View>
    </View>
  );
}
