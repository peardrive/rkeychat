/**
 * A row that slides left under the finger to show its actions (a phone list: Delete, Archive, More). A candidate for
 * PearKit; written with PearKit primitives only.
 *
 * Web only (the phone shell is a web view): the touch listeners are the page's own, so a vertical scroll stays the
 * browser's (`touch-action: pan-y`) and the row's own press is not fired by a swipe. One row is open at a time;
 * a tap on an open row, a swipe back, or another row opening closes it. Elsewhere it draws its children as they are.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, Text, cn, type IconName } from 'pearkit';
import { SWIPE_SLOP, swipeOffset, swipeRest } from './swipe';

export { SWIPE_SLOP, swipeOffset, swipeRest };

export interface SwipeAction {
  key: string;
  label: string;
  icon?: IconName;
  /** `danger` for what removes something. Default neutral. */
  tone?: 'neutral' | 'danger';
  onPress: (e?: unknown) => void;
}

export interface SwipeRowProps {
  actions: SwipeAction[];
  children: React.ReactNode;
  /** Off: the row is drawn as it is (a pointer device, a row with nothing to do). */
  disabled?: boolean;
  /** Width of one action, in px. Default 56. */
  actionWidth?: number;
  className?: string;
}

// the open row's close, so that opening another closes it
let closeOpen: (() => void) | null = null;

export function SwipeRow({ actions, children, disabled, actionWidth = 56, className }: SwipeRowProps) {
  const width = actions.length * actionWidth;
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const node = useRef<React.ComponentRef<typeof View>>(null);
  const live = useRef({ offset: 0, width });
  live.current.width = width;
  live.current.offset = offset;
  const on = !disabled && Platform.OS === 'web' && actions.length > 0;

  const close = useCallback(() => {
    setOffset(0);
    if (closeOpen === close) closeOpen = null;
  }, []);

  useEffect(() => {
    const el = node.current as unknown as HTMLElement | null;
    if (!on || !el?.addEventListener) return;
    let start: { x: number; y: number; base: number; t: number } | null = null;
    let axis: 'x' | 'y' | null = null;
    let last = { x: 0, t: 0, v: 0 };
    let swiped = 0;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1) return;
      start = { x: t.pageX, y: t.pageY, base: live.current.offset, t: e.timeStamp };
      last = { x: t.pageX, t: e.timeStamp, v: 0 };
      axis = null;
      swiped = 0; // a new touch is a new gesture: only the click a swipe itself ends in is dropped
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      const dx = t.pageX - start.x;
      const dy = t.pageY - start.y;
      if (!axis) {
        if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) return;
        axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
        if (axis === 'x') {
          setDragging(true);
          if (closeOpen && closeOpen !== close) closeOpen();
        }
      }
      if (axis !== 'x') return;
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - last.t;
      if (dt > 0) last = { x: t.pageX, t: e.timeStamp, v: (t.pageX - last.x) / dt };
      setOffset(swipeOffset(start.base, dx, live.current.width));
    };
    const onEnd = (e: TouchEvent) => {
      if (axis === 'x') {
        const rest = swipeRest(live.current.offset, live.current.width, e.timeStamp - last.t < 80 ? last.v : 0);
        setOffset(rest);
        closeOpen = rest ? close : closeOpen === close ? null : closeOpen;
        swiped = e.timeStamp;
      }
      setDragging(false);
      start = null;
      axis = null;
    };
    // the press a swipe would otherwise end in
    const onClick = (e: MouseEvent) => {
      if (swiped && e.timeStamp - swiped < 400) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    el.addEventListener('click', onClick, true);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('click', onClick, true);
    };
  }, [on, close]);

  useEffect(() => () => { if (closeOpen === close) closeOpen = null; }, [close]);

  if (!on) return <>{children}</>;
  const open = offset !== 0;
  return (
    <View ref={node} className={cn('relative w-full overflow-hidden rounded-md', className)} style={{ touchAction: 'pan-y' } as never} {...({ dataSet: { swipe: open ? 'open' : 'closed' } } as object)}>
      {open ? (
        // clipped to what the row has uncovered, so the actions never show through it
        <View className="absolute bottom-0 right-0 top-0 overflow-hidden rounded-md" style={{ width: -offset }}>
          <View className="absolute bottom-0 right-0 top-0 flex-row" style={{ width }}>
            {actions.map((a) => (
              <Pressable
                key={a.key}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                onPress={(e) => {
                  close();
                  a.onPress(e);
                }}
                className="h-full items-center justify-center gap-1"
                style={{ width: actionWidth }}
              >
                {/* PearKit's embossed round pad (the dock's, the icon tabs'): small, quiet; red only for what removes */}
                <View
                  className={cn('h-8 w-8 items-center justify-center rounded-full', a.tone === 'danger' ? 'bg-danger' : 'bg-overlay/[0.09]')}
                  style={{ boxShadow: a.tone === 'danger' ? 'inset 0px 1px 1.5px rgba(255,255,255,0.3), inset 0px -1px 1.5px rgba(0,0,0,0.3), 0px 1px 2px rgba(0,0,0,0.25)' : 'inset 0px 1px 1.5px rgba(255,255,255,0.1), inset 0px -1px 1.5px rgba(0,0,0,0.22), 0px 1px 2px rgba(0,0,0,0.2)' } as never}
                >
                  {a.icon ? <Icon name={a.icon} size={14} tone={a.tone === 'danger' ? 'danger-foreground' : 'icon-strong'} /> : null}
                </View>
                <Text variant="micro" tone={a.tone === 'danger' ? 'danger' : 'subtle'} numberOfLines={1} style={{ fontSize: 10 }}>
                  {a.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      <View style={{ transform: [{ translateX: offset }], ...(dragging ? null : ({ transitionProperty: 'transform', transitionDuration: '160ms' } as object)) } as never}>
        {children}
        {open && !dragging ? <Pressable accessibilityLabel="Close the actions" onPress={close} className="absolute bottom-0 left-0 right-0 top-0" /> : null}
      </View>
    </View>
  );
}
