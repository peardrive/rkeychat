/**
 * The lines of a project's settings (Guy, 2026-12-13, note 2026-12-13T20-30-48: "most of these should be one line ...
 * it should look like the members list does right now ... I've got so much information and all I see is one thing").
 *
 * `SettingLine`: a mark at the left, a name, at most a quiet second line, and what sits at the right (a value, a
 * menu). `AddLine`: the + that ends a list ("Add agent", "Invite"); an empty list is only its faint word and this.
 * Kept in the app until they are moved to PearKit beside SettingsRow.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { ActivityIndicator } from 'react-native';
import { Icon, Text, cn, useTheme } from '../kit';

const web = Platform.OS === 'web';

export interface SettingLineProps {
  mark?: React.ReactNode;
  title: React.ReactNode;
  /** The quiet second line. */
  detail?: React.ReactNode;
  /** At the right: a value, a chip, a menu. */
  trailing?: React.ReactNode;
  /** A chevron shows when there is nothing else at the right. */
  onPress?: () => void;
  faint?: boolean;
  accessibilityLabel?: string;
  testID?: string;
}

export function SettingLine({ mark, title, detail, trailing, onPress, faint, accessibilityLabel, testID }: SettingLineProps) {
  const body = (
    <>
      {mark ? <View className="w-6 items-center">{mark}</View> : null}
      <View className="min-w-0 flex-1">
        {typeof title === 'string' ? (
          <Text variant="body" tone={faint ? 'subtle' : 'foreground'} numberOfLines={1}>
            {title}
          </Text>
        ) : (
          title
        )}
        {detail ? (
          typeof detail === 'string' ? (
            <Text variant="caption" tone="subtle" numberOfLines={1}>
              {detail}
            </Text>
          ) : (
            detail
          )
        ) : null}
      </View>
    </>
  );
  return (
    <View className="flex-row items-center gap-1" testID={testID}>
      {onPress ? (
        <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? (typeof title === 'string' ? title : undefined)} onPress={onPress} className={cn('min-w-0 flex-1 flex-row items-center gap-2.5 rounded-md py-1.5 hover:bg-overlay/5 active:bg-overlay/[0.06]', web && 'cursor-pointer')}>
          {body}
          {trailing ? null : <Icon name="chevron-right" size={12} tone="subtle" />}
        </Pressable>
      ) : (
        <View className="min-w-0 flex-1 flex-row items-center gap-2.5 py-1.5" accessibilityLabel={accessibilityLabel}>
          {body}
        </View>
      )}
      {trailing}
    </View>
  );
}

/** The + at the end of a list. */
export function AddLine({ label, onPress, loading, disabled, testID }: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean; testID?: string }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled || loading} testID={testID} className={cn('flex-row items-center gap-2.5 rounded-md py-1.5 hover:bg-overlay/5 active:bg-overlay/[0.06]', web && 'cursor-pointer', disabled && 'opacity-40')}>
      <View className="w-6 items-center">
        <View className="h-[22px] w-[22px] items-center justify-center rounded-full bg-primary/20">{loading ? <ActivityIndicator size="small" color={theme.colors.primary} style={{ transform: [{ scale: 0.6 }] }} /> : <Icon name="add" size={13} tone="primary-text" />}</View>
      </View>
      <Text variant="body" tone="primary-text" weight="semibold" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A section's title with what sits at its right (a small button). Tighter than SectionLabel's own spacing. */
export function LineHeader({ label, count, trailing }: { label: string; count?: number; trailing?: React.ReactNode }) {
  return (
    <View accessibilityRole="header" className="flex-row items-center pb-0.5 pt-4" style={{ minHeight: 28 }}>
      <Text variant="overline" numberOfLines={1} className="flex-1">
        {count ? `${label} · ${count}` : label}
      </Text>
      {trailing}
    </View>
  );
}
