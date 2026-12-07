/**
 * One of your devices, drawn the same way wherever a device is chosen or shown (Guy, 2026-12-07: "a square with
 * rounded corners ... it should just truncate"; "the exact same indicator that we have for peers"). Staged here
 * until it moves into PearKit.
 *
 * - DeviceGlyph: the device's solid shape (phone, laptop, desktop, server), from Phosphor's fill weight.
 * - DeviceMark: the glyph on a raised pad with PearKit's StatusDot over its bottom-right corner (green and glowing
 *   when online, grey when not): the peer list's own dot. This device is ringed in the foreground colour instead
 *   of wearing a dot, so it never reads as "a peer who is online".
 * - DeviceTile: a square button: the mark and the name under it (two lines at most, then cut). Chosen: ringed in
 *   the primary.
 * - DeviceCarousel: one wide card with arrows to either side, for choosing one device among a few ("home base").
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon, StatusDot, Text, cn, embossPad, useTheme } from 'pearkit';
import type { DeviceChoice, DeviceKind } from './deviceKind';

export { deviceKind, type DeviceChoice, type DeviceKind } from './deviceKind';

const PATHS: Record<DeviceKind, string> = {
  phone: 'M176,16H80A24,24,0,0,0,56,40V216a24,24,0,0,0,24,24h96a24,24,0,0,0,24-24V40A24,24,0,0,0,176,16ZM128,224a12,12,0,1,1,12-12A12,12,0,0,1,128,224Z',
  laptop: 'M232,168h-8V72a24,24,0,0,0-24-24H56A24,24,0,0,0,32,72v96H24a8,8,0,0,0-8,8v16a24,24,0,0,0,24,24H216a24,24,0,0,0,24-24V176A8,8,0,0,0,232,168Z',
  desktop: 'M232,64V176a24,24,0,0,1-24,24H48a24,24,0,0,1-24-24V64A24,24,0,0,1,48,40H208A24,24,0,0,1,232,64ZM160,216H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Z',
  server: 'M208,40H48A16,16,0,0,0,32,56V96a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V56A16,16,0,0,0,208,40ZM180,88a12,12,0,1,1,12-12A12,12,0,0,1,180,88Zm28,56H48a16,16,0,0,0-16,16v40a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V160A16,16,0,0,0,208,144Zm-28,48a12,12,0,1,1,12-12A12,12,0,0,1,180,192Z',
};

export function DeviceGlyph({ kind, size = 24, color }: { kind: DeviceKind; size?: number; color?: string }) {
  const theme = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Path d={PATHS[kind]} fill={color ?? theme.colors['icon-strong']} />
    </Svg>
  );
}

export interface DeviceMarkProps {
  kind: DeviceKind;
  /** null: no dot (a device whose state is not known). */
  online: boolean | null;
  /** This device: ringed, no dot. */
  here?: boolean;
  size?: number;
}

export function DeviceMark({ kind, online, here, size = 44 }: DeviceMarkProps) {
  const theme = useTheme();
  const web = Platform.OS === 'web';
  const dot = Math.max(8, Math.round(size * 0.22));
  return (
    <View style={{ width: size, height: size }}>
      <View
        className={cn('items-center justify-center rounded-xl', here && 'border-2 border-foreground/80')}
        style={[{ width: size, height: size, opacity: online === false && !here ? 0.5 : 1 }, embossPad(theme, {}, web)]}
      >
        <DeviceGlyph kind={kind} size={Math.round(size * 0.52)} />
      </View>
      {!here && online !== null ? (
        <View className="absolute items-center justify-center rounded-full bg-pane" style={{ right: -3, bottom: -3, width: dot + 5, height: dot + 5 }}>
          <StatusDot tone={online ? 'success' : 'neutral'} size={dot} glow={online} accessibilityLabel={online ? 'online' : 'offline'} />
        </View>
      ) : null}
    </View>
  );
}

export interface DeviceTileProps {
  name: string;
  kind: DeviceKind;
  online: boolean | null;
  here?: boolean;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  /** The side of the square. Default 76. */
  size?: number;
  testID?: string;
}

export function DeviceTile({ name, kind, online, here, selected, disabled, onPress, size = 76, testID }: DeviceTileProps) {
  const web = Platform.OS === 'web';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}${here ? ', this device' : online === false ? ', offline' : ''}`}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      onPress={disabled ? undefined : onPress}
      testID={testID}
      className={cn('items-center justify-center rounded-xl border-2 px-1', selected ? 'border-primary' : 'border-transparent', web && !disabled && 'cursor-pointer', disabled && 'opacity-40')}
      style={{ width: size, height: size, gap: 4 }}
    >
      <DeviceMark kind={kind} online={online} here={here} size={Math.round(size * 0.46)} />
      <Text variant="micro" weight={selected ? 'bold' : 'medium'} tone={selected ? 'foreground' : 'muted'} numberOfLines={2} className="text-center" style={{ lineHeight: 12 }}>
        {name}
      </Text>
    </Pressable>
  );
}

/** One wide card, arrows either side, dots under: flip through a few devices and land on one. */
export function DeviceCarousel({ items, value, onChange, testID }: { items: DeviceChoice[]; value: string; onChange: (key: string) => void; testID?: string }) {
  const theme = useTheme();
  const web = Platform.OS === 'web';
  const i = Math.max(0, items.findIndex((d) => d.key === value));
  const d = items[i];
  if (!d) return null;
  const go = (step: number) => onChange(items[(i + step + items.length) % items.length]!.key);
  const arrow = (step: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={step < 0 ? 'Previous device' : 'Next device'}
      onPress={() => go(step)}
      disabled={items.length < 2}
      className={cn('items-center justify-center rounded-xl', web && 'cursor-pointer', items.length < 2 && 'opacity-30')}
      style={[{ width: 32, height: 52 }, embossPad(theme, {}, web)]}
    >
      <Icon name={step < 0 ? 'chevron-left' : 'chevron-right'} size={16} tone="icon-strong" />
    </Pressable>
  );
  return (
    <View className="gap-1.5" testID={testID}>
      <View className="flex-row items-center" style={{ gap: 6 }}>
        {arrow(-1)}
        <View className="min-w-0 flex-1 flex-row items-center rounded-xl border-2 border-primary px-3" style={[{ minHeight: 64, gap: 12 }, embossPad(theme, { active: true }, web)]}>
          <DeviceMark kind={d.kind} online={d.online} here={d.here} size={40} />
          <View className="min-w-0 flex-1">
            <Text variant="body" weight="bold" numberOfLines={1}>
              {d.name}
            </Text>
            {d.here || d.online === false ? (
              <Text variant="micro" tone="subtle" numberOfLines={1}>
                {d.here ? 'This device' : 'Offline'}
              </Text>
            ) : null}
          </View>
        </View>
        {arrow(1)}
      </View>
      {items.length > 1 ? (
        <View className="flex-row justify-center" style={{ gap: 5 }}>
          {items.map((x) => (
            <View key={x.key} className={cn('rounded-full', x.key === d.key ? 'bg-primary' : 'bg-overlay/20')} style={{ width: 5, height: 5 }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
