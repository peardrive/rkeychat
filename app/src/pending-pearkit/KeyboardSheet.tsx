/**
 * A window that never hides under the on-screen keyboard (Guy, 2026-12-07: "I should not lose access to the prompt
 * text field nor the buttons at the bottom"). On a narrow screen it is a sheet from the bottom whose foot rests on
 * top of the keyboard and whose body scrolls; on a wide one it is a card in the middle, as PearKit's Dialog is.
 * Staged here until it moves into PearKit (where Dialog could take the same keyboard rule).
 *
 * The keyboard is read from the visual viewport (the part of the page the keyboard leaves visible), which is what
 * a phone's web view shrinks when the keyboard comes up; elsewhere it is taken as 0.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { vars } from 'nativewind';
import { Modal, Platform, Pressable, ScrollView, View, useWindowDimensions, type ScrollView as ScrollViewType } from 'react-native';
import { IconButton, Text, cn, themeToCssVariables, useTheme } from 'pearkit';

/** How much of the window the keyboard covers, and the height left above it. */
export function useKeyboardInset(): { inset: number; visible: number | null } {
  const [k, setK] = useState<{ inset: number; visible: number | null }>({ inset: 0, visible: null });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const read = () => setK({ inset: Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)), visible: Math.round(vv.height) });
    read();
    vv.addEventListener('resize', read);
    vv.addEventListener('scroll', read);
    return () => {
      vv.removeEventListener('resize', read);
      vv.removeEventListener('scroll', read);
    };
  }, []);
  return k;
}

export interface KeyboardSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** The card's width on a wide screen. Default 480. */
  width?: number;
  /** Under this window width it is a sheet from the bottom. Default 640. */
  sheetBelow?: number;
  scrollRef?: React.Ref<React.ComponentRef<typeof ScrollViewType>>;
  testID?: string;
}

export function KeyboardSheet({ open, onClose, title, children, width = 480, sheetBelow = 640, scrollRef, testID }: KeyboardSheetProps) {
  const { width: w, height: h } = useWindowDimensions();
  // a Modal is drawn outside the themed tree: the theme's colours are given to it again, as PearKit's Dialog does
  const theme = useTheme();
  const themeVars = useMemo(() => vars(themeToCssVariables(theme)), [theme]);
  const { inset, visible } = useKeyboardInset();
  const sheet = w < sheetBelow;
  const room = (visible ?? h) - (sheet ? 24 : 48);
  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View className={cn('flex-1', sheet ? 'justify-end' : 'items-center justify-center p-6')} style={[themeVars, sheet ? { paddingBottom: inset } : null]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" className="absolute inset-0 bg-black/60" onPress={onClose} focusable={false} />
        <View
          accessibilityRole={Platform.OS === 'web' ? ('dialog' as never) : undefined}
          aria-modal
          aria-label={title}
          testID={testID}
          className={cn('w-full overflow-hidden border border-overlay/10 bg-pane', sheet ? 'rounded-t-2xl' : 'rounded-xl')}
          style={{ maxWidth: sheet ? undefined : width, maxHeight: Math.max(240, room), boxShadow: '0px 30px 70px 0px rgba(0,0,0,0.55)' } as never}
        >
          {sheet ? <View className="mt-2 self-center rounded-full bg-overlay/20" style={{ width: 36, height: 5 }} /> : null}
          <View className="flex-row items-center justify-between px-4 pt-3">
            <Text variant="title" weight="bold" accessibilityRole="header">
              {title}
            </Text>
            <IconButton icon="close" size="sm" accessibilityLabel="Close" onPress={onClose} />
          </View>
          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, paddingBottom: 16 }}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
