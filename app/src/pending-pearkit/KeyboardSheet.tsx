/**
 * A window that never hides under the on-screen keyboard (Guy, 2026-12-07: "I should not lose access to the prompt
 * text field nor the buttons at the bottom"). On a narrow screen it is a sheet from the bottom whose foot rests on
 * top of the keyboard and whose body scrolls; on a wide one it is a card in the middle, as PearKit's Dialog is.
 * Staged here until it moves into PearKit (where Dialog could take the same keyboard rule).
 *
 * The keyboard is read from the visual viewport (the part of the page the keyboard leaves visible), which is what
 * a phone's web view shrinks when the keyboard comes up; elsewhere it is taken as 0.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { vars } from 'nativewind';
import { Animated, Modal, PanResponder, Platform, Pressable, ScrollView, View, useWindowDimensions, type ScrollView as ScrollViewType } from 'react-native';
import { IconButton, Text, cn, themeToCssVariables, useTheme } from 'pearkit';
import { fitRoom, useScreenFit } from './screenFit';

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
  // the same rule as the Dialog (screenFit): never under the phone's top zone, and in the part really visible
  const edges = useScreenFit(open);
  const fit = fitRoom(edges, { gap: sheet ? 12 : 24, least: 240 });
  const room = edges.height > 0 ? (sheet ? fit.frame - fit.padTop : fit.maxHeight) : (visible ?? h) - (sheet ? 24 : 48);
  // a sheet goes down to the glass's edge, so its last row is kept above the phone's home bar (the keyboard, while
  // one is up, already covers the bar)
  const foot = sheet && !fit.typing ? edges.bottom : 0;
  // the pull bar works (Guy, 2026-12-08: "I've got the little bar at the top ... as if I can tap to drag it, but I
  // cannot ... I should be able to just click and drag it down and make it go away"): the top of the sheet follows a
  // finger down; let go far enough (or flick) and it closes, otherwise it springs back
  const drag = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (open) drag.setValue(0);
  }, [open, drag]);
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 4,
        onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 90 || g.vy > 0.8) {
            Animated.timing(drag, { toValue: 600, duration: 160, useNativeDriver: false }).start(() => onClose());
          } else {
            Animated.spring(drag, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
          }
        },
        onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: false }).start(),
      }),
    [drag, onClose],
  );
  // in a browser (the phone app is one) the pointer is followed directly: touch and mouse alike
  const handle = useRef<unknown>(null);
  useEffect(() => {
    const el = handle.current as unknown as HTMLElement | null;
    if (!open || Platform.OS !== 'web' || !el?.addEventListener) return;
    let start: number | null = null;
    let last = 0;
    let lastAt = 0;
    let speed = 0;
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('[role="button"]')) return; // the X stays a button
      start = e.clientY;
      last = e.clientY;
      lastAt = e.timeStamp;
      el.setPointerCapture?.(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (start === null) return;
      speed = (e.clientY - last) / Math.max(1, e.timeStamp - lastAt);
      last = e.clientY;
      lastAt = e.timeStamp;
      drag.setValue(Math.max(0, e.clientY - start));
    };
    const up = (e: PointerEvent) => {
      if (start === null) return;
      const dy = e.clientY - start;
      start = null;
      if (dy > 90 || speed > 0.8) Animated.timing(drag, { toValue: 600, duration: 160, useNativeDriver: false }).start(() => onClose());
      else Animated.spring(drag, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [open, drag, onClose, sheet]);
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
        <Animated.View style={{ width: '100%', alignItems: sheet ? undefined : 'center', transform: [{ translateY: drag }] } as never}>
        <View
          accessibilityRole={Platform.OS === 'web' ? ('dialog' as never) : undefined}
          aria-modal
          aria-label={title}
          testID={testID}
          className={cn('w-full overflow-hidden border border-overlay/10 bg-pane', sheet ? 'rounded-t-2xl' : 'rounded-xl')}
          style={{ maxWidth: sheet ? undefined : width, maxHeight: Math.max(240, room), boxShadow: '0px 30px 70px 0px rgba(0,0,0,0.55)' } as never}
        >
          <View ref={handle as never} {...(sheet && Platform.OS !== 'web' ? pan.panHandlers : {})} style={sheet ? ({ cursor: 'grab', touchAction: 'none' } as never) : undefined}>
            {sheet ? <View className="mt-2 self-center rounded-full bg-overlay/30" style={{ width: 40, height: 5 }} testID="sheet-grabber" /> : null}
            <View className="flex-row items-center justify-between px-4 pt-3">
              <Text variant="title" weight="bold" accessibilityRole="header">
                {title}
              </Text>
              {/* a bold, thick X (Guy, 2026-12-08: "not a little, thin, flimsy X button") */}
              <IconButton icon="close" size="md" variant="subtle" accessibilityLabel="Close" onPress={onClose} />
            </View>
          </View>
          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, paddingBottom: 16 + foot }}>
            {children}
          </ScrollView>
        </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
