// STAGED COPY, to delete: PearKit develop (0ed7202, feat/chat-guides) AddStack.tsx, copied 2026-12-16 only because the
// app's PearKit (feat/chat-shell) is not on develop yet. Guy chose release first, swap after: when develop has both
// branches, point the app at it and delete this folder (AddMenu/USING.md, "Ways it has been got wrong" 4).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { cn } from '../../../../../pearkit--projects-shell/src/utils/cn';
import type { IconSource } from '../../../../../pearkit--projects-shell/src/icons/Icon';
import { AddFanIcon } from '../AddFanIcon';
import { IconButton, type IconButtonSize } from '../../../../../pearkit--projects-shell/src/components/IconButton/IconButton';
import { Text } from '../../../../../pearkit--projects-shell/src/components/Text/Text';
import { AddLayer, AddTile, useAnchor, useReducedMotion } from './AddShared';
import { stackPlace, stackTilt, type AddItem, type StackRoom } from './addMenuLogic';

export interface AddStackProps {
  /** What can be added: `standardAddItems({...})`, then any sources connected from a space (`kind: 'space'`). */
  items: AddItem[];
  /** The button's icon. Default: the fan with a plus (`AddFanIcon`). */
  icon?: IconSource;
  size?: IconButtonSize;
  accessibilityLabel?: string;
  disabled?: boolean;
  /** `auto` (default): a grid where there is room above the button, a straight list on a small screen. */
  layout?: StackRoom['layout'];
  /** Space at the top of the window the cards must not cover (a header, a banner). */
  reserveTop?: number;
  /** Cards per row of the grid. Default 3. */
  columns?: number;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

const STAGGER_MS = 35;

/**
 * The chat's add menu, the fan-out version: the things fan up out of the button like a Dock stack, each card a
 * moment after the last. It arranges itself to the room it has: a grid above the button where there is room, a
 * straight list on a small screen or when something sits above. A source connected from a space is one more card;
 * the grid grows a row. A letter picks a card while it is open; Escape closes it.
 *
 * Its sibling is `AddMenu`, the familiar menu with a line of explanation per row. Both exist: an agent asked for
 * "the add menu" without being told which asks which one.
 */
export function AddStack({
  items,
  icon = <AddFanIcon size={17} />,
  size = 'sm',
  accessibilityLabel = 'Add to the message',
  disabled,
  layout,
  reserveTop,
  columns,
  onOpenChange,
  className,
  style,
}: AddStackProps) {
  const [open, setOpen] = useState(false);
  const { ref, anchor, measure } = useAnchor();
  const screen = useWindowDimensions();
  const reduced = useReducedMotion();
  const native = Platform.OS !== 'web';
  const fans = useMemo(() => items.map(() => new Animated.Value(0)), [items.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const setOpenTold = useCallback(
    (v: boolean) => {
      setOpen(v);
      onOpenChange?.(v);
    },
    [onOpenChange],
  );
  const close = useCallback(() => setOpenTold(false), [setOpenTold]);
  const pick = useCallback(
    (it: AddItem) => {
      setOpenTold(false);
      it.onSelect();
    },
    [setOpenTold],
  );
  const place = anchor ? stackPlace(items.length, anchor, { screen, reserveTop, layout, columns }) : null;

  useEffect(() => {
    if (!open) return;
    if (reduced) {
      fans.forEach((f) => f.setValue(1));
      return;
    }
    fans.forEach((f) => f.setValue(0));
    const anim = Animated.stagger(
      STAGGER_MS,
      fans.map((f) => Animated.spring(f, { toValue: 1, friction: 7, tension: 90, useNativeDriver: native })),
    );
    anim.start();
    return () => anim.stop();
  }, [open, reduced, fans, native]);

  // Each card starts folded at the button, small and tilted, and springs to its place.
  const from = anchor ? { x: anchor.x + anchor.width / 2, y: anchor.y + anchor.height / 2 } : { x: 0, y: 0 };

  return (
    <View ref={ref} collapsable={false} className={className} style={style}>
      <IconButton
        icon={icon}
        size={size}
        variant="ghost"
        active={open}
        disabled={disabled}
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ expanded: open, disabled: !!disabled }}
        onPress={async () => {
          if (open) return close();
          await measure();
          setOpenTold(true);
        }}
      />
      <AddLayer open={open && !!place} onClose={close} items={items} pick={pick}>
        {place ? (
          <View
            accessibilityRole="menu"
            accessibilityLabel={accessibilityLabel}
            className="absolute inset-0"
            pointerEvents="box-none"
          >
            {items.map((it, i) => {
              const c = place.cards[i]!;
              const f = fans[i] ?? new Animated.Value(1);
              const dx = from.x - (c.left + c.width / 2);
              const dy = from.y - (c.top + c.height / 2);
              const grid = place.mode === 'grid';
              return (
                <Animated.View
                  key={it.key}
                  style={
                    {
                      position: 'absolute',
                      left: c.left,
                      top: c.top,
                      width: c.width,
                      height: c.height,
                      opacity: f.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
                      transform: [
                        { translateX: f.interpolate({ inputRange: [0, 1], outputRange: [dx, 0] }) },
                        { translateY: f.interpolate({ inputRange: [0, 1], outputRange: [dy, 0] }) },
                        { rotate: f.interpolate({ inputRange: [0, 1], outputRange: [`${stackTilt(i)}deg`, '0deg'] }) },
                        { scale: f.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) },
                      ],
                    } as unknown as ViewStyle
                  }
                >
                  <Pressable
                    accessibilityRole="menuitem"
                    accessibilityLabel={it.title ?? it.label}
                    accessibilityHint={it.description}
                    accessibilityState={{ disabled: !!it.disabled }}
                    disabled={it.disabled}
                    onPress={() => pick(it)}
                    className={cn(
                      'h-full w-full border border-overlay/10 bg-pane hover:border-primary/60 active:bg-overlay/[0.06]',
                      grid
                        ? 'items-center justify-center gap-1 rounded-2xl'
                        : 'flex-row items-center gap-2.5 rounded-xl px-2',
                      Platform.OS === 'web' && !it.disabled && 'cursor-pointer',
                      it.disabled && 'opacity-40',
                    )}
                    style={{ boxShadow: '0px 10px 26px rgba(0,0,0,0.4)' } as ViewStyle}
                  >
                    <AddTile item={it} size={grid ? 30 : 28} glyph={grid ? 18 : 16} />
                    <Text
                      variant={grid ? 'micro' : 'body-sm'}
                      tone="foreground"
                      weight="semibold"
                      numberOfLines={1}
                      className={grid ? undefined : 'flex-1'}
                    >
                      {it.label}
                    </Text>
                  </Pressable>
                </Animated.View>
              );
            })}
          </View>
        ) : null}
      </AddLayer>
    </View>
  );
}
