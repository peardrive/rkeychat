/**
 * The options button of a list row: a small embossed round pad with the dots, the same pad the swipe actions use
 * (Guy, 2026-12-15: "have it on the main list item with the same little embossed button for options"). The swipe
 * holds only what removes; everything else is behind this. A candidate for PearKit; PearKit primitives only.
 */
import React, { useState } from 'react';
import { Platform, Pressable, View, type GestureResponderEvent } from 'react-native';
import { Icon, cn, type MenuItem } from 'pearkit';
import { Menu } from './GlassMenu';

export interface OptionsPadProps {
  onPress: (e: GestureResponderEvent) => void;
  accessibilityLabel: string;
  /** 'sm' 24 px (a sidebar row), 'md' 28 px (a settings line). Default 'md'. */
  size?: 'sm' | 'md';
  testID?: string;
  className?: string;
}

export function OptionsPad({ onPress, accessibilityLabel, size = 'md', testID, className }: OptionsPadProps) {
  const px = size === 'sm' ? 24 : 28;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} hitSlop={8} testID={testID} className={cn('items-center justify-center', Platform.OS === 'web' && 'cursor-pointer', className)}>
      {({ pressed }) => (
        <View
          className={cn('items-center justify-center rounded-full', pressed ? 'bg-overlay/[0.16]' : 'bg-overlay/[0.08]')}
          style={{ width: px, height: px, boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.1), inset 0px -1px 1.5px rgba(0,0,0,0.22), 0px 1px 2px rgba(0,0,0,0.2)' } as never}
        >
          <Icon name="more" size={size === 'sm' ? 12 : 14} tone="icon-strong" />
        </View>
      )}
    </Pressable>
  );
}

/** The pad with its menu under it: everything on a row that is not removing. */
export function OptionsMenu({ items, accessibilityLabel, size, testID, width = 220 }: { items: MenuItem[]; accessibilityLabel: string; size?: 'sm' | 'md'; testID?: string; width?: number }) {
  const [at, setAt] = useState<{ x: number; y: number } | undefined>();
  const open = (e: GestureResponderEvent) => {
    const el = (e as unknown as { currentTarget?: Element }).currentTarget;
    const r = el?.getBoundingClientRect?.();
    setAt(r ? { x: r.right, y: r.bottom + 4 } : { x: 0, y: 0 });
  };
  return (
    <>
      <OptionsPad accessibilityLabel={accessibilityLabel} onPress={open} size={size} testID={testID} />
      <Menu open={!!at} onClose={() => setAt(undefined)} items={items} align="right" anchor={at} width={width} />
    </>
  );
}
