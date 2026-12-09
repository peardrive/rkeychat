/**
 * Staged here until rKeyChat moves to PearKit develop: PearKit's emoji-reaction tool (its branch
 * feat/emoji-reactions, 2026-12-09, the one made from PearDrive's): the add button, a filled smiley with a small
 * plus, and the box it opens, a pill of the person's most used emoji with one button at its end for all the others.
 * The owner, 2026-12-09: "I think I just like the new clean, thick and filled icon for the little emoji plus. And
 * then I hit it and it expands out to the most recent or most used. And then you have that plus button to see more
 * and open up the entire library. And if you click anywhere off of it, it goes away."
 *
 * The same props as PearKit's `ReactionAddButton` and `ReactionBox`, so the move is a change of import. What differs
 * is in reactionsLogic.ts beside this (the heart, and `prefer`), and the button at the pill's end is a plus here
 * (PearKit's draws three dots).
 */
import React, { useEffect, useMemo } from 'react';
import { Modal, Platform, Pressable, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { vars } from 'nativewind';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';
import { useTheme } from '../../../../pearkit--projects-shell/src/theme/ThemeProvider';
import { themeToCssVariables } from '../../../../pearkit--projects-shell/src/theme/createTheme';
import { IconButton } from '../../../../pearkit--projects-shell/src/components/IconButton/IconButton';
import { Text } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import type { IconName } from '../../../../pearkit--projects-shell/src/icons/registry';
import { Icon } from './Icon';
import { PILL_CELL, PILL_GAP, PILL_MAX, PILL_PAD, boxPlace, isHeart, pillReactions, pillSize, type ReactionAnchor } from './reactionsLogic';

export interface ReactionAddButtonProps {
  /** The box is open: the button shows pressed, and a press closes it. */
  open?: boolean;
  onPress: () => void;
  size?: 'sm' | 'md';
  accessibilityLabel?: string;
  /** Where the box is measured from. */
  anchorRef?: React.Ref<React.ComponentRef<typeof View>>;
}

/**
 * The add button: a filled, embossed smiley with a small plus. It is a toggle: a press opens the box, a press again
 * closes it. Nothing is added unless an emoji is picked.
 */
export function ReactionAddButton({ open = false, onPress, size = 'md', accessibilityLabel = 'React', anchorRef }: ReactionAddButtonProps) {
  return (
    <View ref={anchorRef} collapsable={false}>
      <IconButton
        icon={<Icon name={'emoji-add-solid' as IconName} emboss size={size === 'sm' ? 16 : 18} tone={open ? 'foreground' : 'icon-strong'} />}
        size={size === 'sm' ? 'xs' : 'sm'}
        variant="ghost"
        active={open}
        className="rounded-full"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ expanded: open }}
        tooltip={open ? undefined : accessibilityLabel}
        onPress={onPress}
      />
    </View>
  );
}

export interface ReactionBoxProps {
  open: boolean;
  /** A press anywhere else, or Escape. */
  onClose: () => void;
  /** An emoji picked. The box closes. */
  onPick: (c: string) => void;
  /** The button it opens from, in window coordinates. Without one it opens in the middle of the window. */
  anchor?: ReactionAnchor | null;
  /** The person's most recent or most used, first first; the standard set fills the rest. */
  recent?: readonly string[];
  /** How many the pill holds, 6 to 8. Default 8. */
  count?: number;
  /** The button at the pill's end: opens the full emoji list. Left out, no button. */
  onMore?: () => void;
  /** Which side of the button the pill opens on, when there is room. Default `above`. */
  prefer?: 'above' | 'below';
}

function Cell({ c, onPick }: { c: string; onPick: (c: string) => void }) {
  return (
    <Pressable
      onPress={() => onPick(c)}
      accessibilityRole="menuitem"
      accessibilityLabel={isHeart(c) ? 'Heart' : c}
      className={cn(
        'items-center justify-center rounded-full hover:bg-overlay/[0.10] focus:bg-overlay/[0.10] active:bg-overlay/[0.14]',
        Platform.OS === 'web' && 'cursor-pointer',
      )}
      style={{ width: PILL_CELL, height: PILL_CELL }}
    >
      {/* emoji-ok: reaction content */}
      <Text style={{ fontSize: 19, lineHeight: PILL_CELL - 6 }}>{c}</Text>
    </Pressable>
  );
}

/**
 * The box of emoji: a pill of the person's 6 to 8 (most recent or most used, then the standard set), and one button
 * at its end for any other. It sits beside the button it opens from, inside the window. A pick sends it and closes
 * the box; a press anywhere else, or Escape, closes it.
 */
export function ReactionBox({ open, onClose, onPick, anchor, recent, count = PILL_MAX, onMore, prefer = 'above' }: ReactionBoxProps) {
  const theme = useTheme();
  const themeVars = useMemo(() => vars(themeToCssVariables(theme)), [theme]);
  const screen = useWindowDimensions();
  const emojis = useMemo(() => pillReactions(recent, count), [recent, count]);
  const { width, height } = pillSize(emojis.length, !!onMore);

  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const place = anchor
    ? boxPlace(anchor, { width, height }, screen, prefer)
    : { left: Math.max(8, Math.round((screen.width - width) / 2)), top: Math.max(8, Math.round((screen.height - height) / 2)) };

  return (
    <Modal visible={open} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View className="flex-1" style={themeVars}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close the reactions" className="absolute inset-0" onPress={onClose} focusable={false} />
        <View
          accessibilityRole="menu"
          accessibilityLabel="React"
          className="absolute flex-row items-center rounded-full border border-overlay/[0.14] bg-pane"
          style={{ left: place.left, top: place.top, height, padding: PILL_PAD, gap: PILL_GAP, boxShadow: '0px 10px 30px 0px rgba(0,0,0,0.5)' } as ViewStyle}
        >
          {emojis.map((c) => (
            <Cell
              key={c}
              c={c}
              onPick={(e) => {
                onClose();
                onPick(e);
              }}
            />
          ))}
          {onMore ? (
            <IconButton
              icon="add"
              size="sm"
              accessibilityLabel="More emoji"
              tooltip="More emoji"
              className="rounded-full"
              onPress={() => {
                onClose();
                onMore();
              }}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
