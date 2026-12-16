/**
 * PearKit's "Reply to this" over selected words (Chat/SelectionReply.web.tsx in PearKit 0.4.0), which its index does
 * not export: RoomMessage needs it because the app draws its own rows (see RoomMessage.tsx). The same code; on a
 * phone the selection menu is the platform's own, so nothing is drawn. Goes with RoomMessage.
 */
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, View, type ViewStyle } from 'react-native';
import { Icon, Text } from 'pearkit';

export interface SelectionReplyProps {
  /** The view whose selected words can be answered. */
  containerRef: React.RefObject<unknown>;
  onReply: (text: string) => void;
  label?: string;
}

const CHIP_TRACK = 160;

export function SelectionReply(props: SelectionReplyProps) {
  return Platform.OS === 'web' ? <WebSelectionReply {...props} /> : null;
}

function WebSelectionReply({ containerRef, onReply, label = 'Reply to this' }: SelectionReplyProps) {
  const [sel, setSel] = useState<{ text: string; x: number; y: number } | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onChange = () => {
      const root = containerRef.current as unknown as HTMLElement | null;
      const s = window.getSelection();
      if (!root || !s || s.isCollapsed || !s.rangeCount) return setSel(null);
      const range = s.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return setSel(null);
      const text = s.toString().trim();
      if (!text) return setSel(null);
      const r = range.getBoundingClientRect();
      const b = root.getBoundingClientRect();
      const x = Math.min(Math.max(r.left - b.left + r.width / 2, CHIP_TRACK / 2), Math.max(CHIP_TRACK / 2, b.width - CHIP_TRACK / 2));
      setSel({ text, x, y: r.top - b.top });
    };
    document.addEventListener('selectionchange', onChange);
    return () => document.removeEventListener('selectionchange', onChange);
  }, [containerRef]);

  if (!sel) return null;
  const take = () => {
    const text = sel.text;
    setSel(null);
    window.getSelection()?.removeAllRanges();
    onReply(text);
  };
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: sel.x - CHIP_TRACK / 2, top: sel.y - 30, width: CHIP_TRACK, alignItems: 'center', zIndex: 20 }}>
      <Pressable
        onPressIn={take}
        accessibilityRole="button"
        accessibilityLabel={label}
        className="cursor-pointer flex-row items-center gap-1 rounded-full border border-overlay/10 bg-tooltip px-2 py-1"
        style={{ boxShadow: '0px 6px 16px 0px rgba(0,0,0,0.5)' } as ViewStyle}
      >
        <Icon name="reply" size={12} tone="tooltip-foreground" />
        <Text variant="micro" weight="semibold" tone="tooltip-foreground" numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    </View>
  );
}
