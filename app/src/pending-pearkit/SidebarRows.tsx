/**
 * Two sidebar rows PearKit's `SidebarItem` cannot draw yet (it has one line and an icon):
 *  - `SidebarGroupRow`: a collapsible group head with an avatar, a title, a subtitle and a trailing badge
 *    (a project with its folder name);
 *  - `SidebarThreadItem`: a two-line row: title + time on the first line, a snippet and a badge on the second
 *    (a conversation), with a pulsing dot when something is happening in it.
 * Candidates for PearKit; written with PearKit primitives only.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Avatar, CountBadge, Icon, StatusDot, Text, Tooltip, cn, useSidebar, type StatusTone } from 'pearkit';

/** Touch-first device: rows grow to 44px targets. */
const touch = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

// Whether a finger is on the glass right now (a mouse held down is not one).
let fingerDown = false;
if (typeof document !== 'undefined') {
  const up = () => { fingerDown = false; };
  document.addEventListener('touchstart', () => { fingerDown = true; }, { capture: true, passive: true });
  document.addEventListener('touchend', up, true);
  document.addEventListener('touchcancel', up, true);
}

/**
 * Call when a held finger opens something under itself (a menu). Lifting the finger is then not a tap: the click
 * the browser makes of it landed on the menu's backdrop and closed the menu as it appeared (2026-11-30, found by
 * the phone-conversation-hold screenshot check). The one click that follows the lift is dropped; nothing is dropped
 * for a mouse.
 */
export function holdRelease() {
  if (!fingerDown || typeof document === 'undefined') return;
  const stop = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  const lifted = () => {
    document.removeEventListener('touchend', lifted, true);
    document.removeEventListener('touchcancel', lifted, true);
    setTimeout(() => document.removeEventListener('click', stop, true), 80);
  };
  document.addEventListener('click', stop, true);
  document.addEventListener('touchend', lifted, true);
  document.addEventListener('touchcancel', lifted, true);
}
const held = (onLongPress?: (e?: unknown) => void) => (onLongPress ? (e?: unknown) => { holdRelease(); onLongPress(e); } : undefined);

export interface SidebarGroupRowProps {
  seed: string;
  title: string;
  subtitle?: string;
  unread?: number;
  selected?: boolean;
  /** Expanded? Without `onToggle` the row has nothing to expand: no chevron (a project still being made). */
  open?: boolean;
  onToggle?: () => void;
  onPress?: () => void;
  /**
   * A long press (or a right click) on the row: the project's actions. It gets the event, so the menu can hang from
   * the row (a right click once passed nothing, and the menu opened in the middle of the window: Guy, 2026-11-30).
   */
  onLongPress?: (e?: unknown) => void;
  /** A live dot on the avatar (a seat is thinking somewhere in the group). */
  live?: boolean;
  /** Greyed: the group can be read, nothing more (a space its owner deleted). */
  muted?: boolean;
  trailing?: React.ReactNode;
  /** What stands for the group at the left, in place of its avatar (a team's group bubble). */
  mark?: React.ReactNode;
}

export function SidebarGroupRow({ seed, title, subtitle, unread = 0, selected, open = false, onToggle, onPress, onLongPress, live, muted, trailing, mark }: SidebarGroupRowProps) {
  const { collapsed } = useSidebar();
  const avatar = (
    <View className="relative">
      {mark ?? <Avatar seed={seed} size={collapsed ? 28 : 24} label={title} />}
      {live ? (
        <View className="absolute -bottom-px -right-px rounded-full bg-sidebar p-px">
          <StatusDot tone="primary" size={7} pulse />
        </View>
      ) : null}
    </View>
  );
  if (collapsed) {
    return (
      <Tooltip label={title} shortcut={unread ? String(unread) : undefined} placement="right" offset={10}>
        <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress ?? onToggle} className={cn('h-[34px] w-[34px] items-center justify-center rounded-md', selected ? 'bg-selected' : 'hover:bg-overlay/5')}>
          {avatar}
          {unread ? (
            <View className="absolute right-0.5 top-0.5">
              <StatusDot tone="warning" size={6} />
            </View>
          ) : null}
        </Pressable>
      </Tooltip>
    );
  }
  // Two buttons side by side (never nested): the row selects or expands, the chevron only toggles.
  return (
    <View {...({ dataSet: { project: title } } as object)} className={cn('app-region-no-drag w-full flex-row items-center rounded-md pr-1.5', selected ? 'bg-selected' : 'hover:bg-overlay/5')}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open, selected: !!selected }}
        onPress={onPress ?? onToggle}
        onLongPress={held(onLongPress)}
        delayLongPress={350}
        className={cn('min-w-0 flex-1 flex-row items-center gap-2.5 pl-2 pr-1', touch ? 'py-2.5' : 'py-1.5', Platform.OS === 'web' && 'cursor-pointer select-none', muted && 'opacity-50')}
        {...(onLongPress && Platform.OS === 'web' ? ({ onContextMenu: (e: { preventDefault: () => void }) => { e.preventDefault(); onLongPress(e); } } as object) : {})}
      >
        {avatar}
        <View className="min-w-0 flex-1">
          <Text variant="body-lg" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="caption" tone="subtle" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {unread ? <CountBadge value={unread} tone="warning" /> : null}
      </Pressable>
      {trailing}
      {onToggle ? (
        <Pressable accessibilityRole="button" accessibilityLabel={open ? 'Collapse' : 'Expand'} accessibilityState={{ expanded: open }} onPress={onToggle} hitSlop={touch ? 12 : 6} className={cn('items-center justify-center rounded-xs hover:bg-overlay/[0.08]', touch ? 'h-8 w-8' : 'h-5 w-5', Platform.OS === 'web' && 'cursor-pointer')}>
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={12} tone="subtle" />
        </Pressable>
      ) : null}
    </View>
  );
}

export interface SidebarThreadItemProps {
  title: string;
  snippet?: string;
  time?: string;
  unread?: number;
  selected?: boolean;
  /** Something is happening in this thread right now (a seat is thinking): pulsing dot. */
  live?: boolean;
  liveTone?: StatusTone;
  onPress?: () => void;
  /** A long press (or a right click) on the row: the thread's actions. It gets the event, for the menu's place. */
  onLongPress?: (e?: unknown) => void;
  /**
   * A control at the row's right end (the ⋯ of its actions), shown under the pointer in place of the time. A
   * sibling of the row's button, never inside it. `trailingShown` keeps it up (its menu is open).
   */
  trailing?: React.ReactNode;
  trailingShown?: boolean;
  /** Greyed: it can be read, nothing more. */
  muted?: boolean;
  /** Indent under a group head. Default true. */
  nested?: boolean;
}

export function SidebarThreadItem({ title, snippet, time, unread = 0, selected, live, liveTone = 'primary', onPress, onLongPress, trailing, trailingShown, muted, nested = true }: SidebarThreadItemProps) {
  const { collapsed } = useSidebar();
  if (collapsed) return null;
  return (
    <View {...({ dataSet: { conversation: title } } as object)} className={cn('group app-region-no-drag relative w-full rounded-md', selected ? 'bg-selected' : 'hover:bg-overlay/5')}>
    <Pressable
      accessibilityRole={Platform.OS === 'web' ? 'link' : 'button'}
      accessibilityLabel={title}
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      onLongPress={held(onLongPress)}
      delayLongPress={350}
      className={cn('w-full flex-row items-center gap-2 rounded-md pr-2', touch ? 'py-2' : 'py-[6px]', nested ? 'pl-[42px]' : 'pl-2.5', Platform.OS === 'web' && 'cursor-pointer select-none', !selected && 'active:bg-overlay/[0.08]', muted && 'opacity-50')}
      {...(onLongPress && Platform.OS === 'web' ? ({ onContextMenu: (e: { preventDefault: () => void }) => { e.preventDefault(); onLongPress(e); } } as object) : {})}
    >
      <View className="min-w-0 flex-1 gap-px">
        <View className="flex-row items-center gap-1.5">
          {live ? <StatusDot tone={liveTone} size={6} pulse /> : null}
          <Text variant="body" weight={unread || selected ? 'semibold' : 'medium'} numberOfLines={1} className="min-w-0 flex-1">
            {title}
          </Text>
          {time ? (
            <Text variant="micro" tone="subtle" className={trailing ? (trailingShown ? 'opacity-0' : 'group-hover:opacity-0') : undefined}>
              {time}
            </Text>
          ) : null}
        </View>
        {snippet ? (
          <View className="flex-row items-center gap-1.5">
            <Text variant="caption" tone="subtle" numberOfLines={1} className="min-w-0 flex-1">
              {snippet}
            </Text>
            {unread ? <CountBadge value={unread} tone="warning" /> : null}
          </View>
        ) : unread ? (
          <View className="flex-row justify-end">
            <CountBadge value={unread} tone="warning" />
          </View>
        ) : null}
      </View>
    </Pressable>
      {trailing ? <View className={cn('absolute right-1.5 top-[3px]', trailingShown ? 'opacity-100' : 'opacity-0 focus-within:opacity-100 group-hover:opacity-100')}>{trailing}</View> : null}
    </View>
  );
}
