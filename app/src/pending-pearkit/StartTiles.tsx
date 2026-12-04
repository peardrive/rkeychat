/**
 * The two ways to start, side by side at the top of Home: make something new (left), or join with a key someone sent
 * (right). PearDrive's home has the same pair ("New Space" / "Join a Space", `homeTop()`, `.hm-starts`); Guy,
 * 2026-12-04: "we could use the same exact block or button element that PairDrive uses on their homepage ... to the
 * left, create new, and to the right, join with key". Staged here until it moves into PearKit, so both apps draw one.
 *
 * Narrow places (the desktop sidebar) keep the two side by side and drop the second line.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, Text, cn, type IconName } from 'pearkit';

export interface StartTile {
  key: string;
  icon: IconName;
  title: string;
  /** The line under the title; hidden when `compact`. */
  subtitle?: string;
  onPress: () => void;
  testID?: string;
}

export interface StartTilesProps {
  tiles: [StartTile, StartTile];
  compact?: boolean;
  className?: string;
}

export function StartTiles({ tiles, compact, className }: StartTilesProps) {
  const web = Platform.OS === 'web';
  return (
    <View className={cn('w-full flex-row', className)} style={{ gap: 8 }}>
      {tiles.map((t) => (
        <Pressable
          key={t.key}
          accessibilityRole="button"
          accessibilityLabel={t.title}
          onPress={t.onPress}
          testID={t.testID}
          className={cn('min-w-0 flex-1 flex-row items-center rounded-card border border-overlay/10 bg-overlay/5 hover:bg-overlay/10', compact ? 'px-2 py-2' : 'px-3 py-3', web && 'cursor-pointer')}
          style={{ gap: compact ? 6 : 10 }}
        >
          {compact ? (
            <Icon name={t.icon} size={14} />
          ) : (
            <View className="items-center justify-center rounded-md bg-overlay/10" style={{ width: 38, height: 38 }}>
              <Icon name={t.icon} size={18} />
            </View>
          )}
          <View className="min-w-0 flex-1">
            <Text variant={compact ? 'body-sm' : 'body'} numberOfLines={1} style={{ fontWeight: '600' }}>
              {t.title}
            </Text>
            {!compact && t.subtitle ? (
              <Text variant="micro" tone="subtle" numberOfLines={1}>
                {t.subtitle}
              </Text>
            ) : null}
          </View>
        </Pressable>
      ))}
    </View>
  );
}
