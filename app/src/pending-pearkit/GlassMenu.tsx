/**
 * Every menu of the app, in one look: the list a held message opens (CalmHeld's Reply, Copy, Details, Delete).
 * Guy, 2026-12-25: "make the drop menu more modern and touch friendly with a bigger sizing that takes the glassy new
 * style ... the context menu with reply, copy, etc when you click a comment in the chat, THAT should be the style
 * and sizing of every menu in the GUI of this app."
 *
 * `Menu` and `MenuButton` take what PearKit's take (`items`, `anchor`, `align`, `width`), so the app's menus changed
 * by changing which one `kit.ts` hands out. The surface, the rows and their sizes are the calm list's own classes
 * (calmLooks.ts): 42 px rows, a bold filled icon, 15.5 px words. A candidate for PearKit: its Menu in this look.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { AppModal as Modal, Icon, cn, type IconSource, type MenuItem } from 'pearkit';

export type MenuAnchor = { x: number; y: number };

export interface GlassMenuProps {
  open: boolean;
  /** Called after an item is chosen, on a press outside, and on Escape. */
  onClose: () => void;
  items: MenuItem[];
  /** The point the list hangs from, in window coordinates. Without one it opens in the middle of the screen. */
  anchor?: MenuAnchor;
  /** Which edge of the list sits on `anchor.x`. Default `left`. */
  align?: 'left' | 'right';
  /** The least width in px. The list is never narrower than the held message's (224). */
  width?: number;
  testID?: string;
}

const EDGE = 10;
const LEAST = 224;

/** Where the list stands: hung from its anchor, moved only as far as it takes for all of it to be on the screen. */
export function menuSpot(anchor: MenuAnchor | undefined, align: 'left' | 'right', size: { width: number; height: number }, screen: { width: number; height: number }): { left: number; top: number } {
  if (!anchor) return { left: Math.max(EDGE, (screen.width - size.width) / 2), top: Math.max(EDGE, (screen.height - size.height) / 2) };
  const wanted = align === 'right' ? anchor.x - size.width : anchor.x;
  const left = Math.max(EDGE, Math.min(wanted, screen.width - size.width - EDGE));
  // no room under the anchor: it opens upwards from it
  const below = anchor.y + size.height + EDGE <= screen.height;
  const top = below ? anchor.y : Math.max(EDGE, Math.min(anchor.y - size.height - 8, screen.height - size.height - EDGE));
  return { left, top: Math.max(EDGE, top) };
}

const iconOf = (icon: IconSource | undefined, danger: boolean, tone?: string) =>
  typeof icon === 'string' ? <Icon name={icon as never} solid size={19} tone={(danger ? 'danger' : tone ?? 'foreground') as never} /> : (icon as React.ReactNode) ?? <span style={{ width: 19 }} />;

export function Menu({ open, onClose, items, anchor, align = 'left', width, testID = 'glass-menu' }: GlassMenuProps) {
  const list = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);
  const opened = useRef(0);
  useLayoutEffect(() => {
    if (!open) return setSpot(null);
    opened.current = Date.now();
    const el = list.current;
    if (!el) return;
    setSpot(menuSpot(anchor, align, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
  }, [open, anchor?.x, anchor?.y, align, items.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open || !items.length) return null;
  // a press beside the list closes it; not the end of the very press that opened it
  const shut = (e: React.MouseEvent) => { if (e.target === e.currentTarget && Date.now() - opened.current > 250) onClose(); };
  const some = items.some((it) => !('separator' in it) && it.shortcut);
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <div className="rkc-menu-catch" onClick={shut} data-testid={`${testID}-catch`}>
        <div
          ref={list}
          role="menu"
          className="rkc-calm-surface rkc-calm-pop rkc-menu"
          data-testid={testID}
          style={{ position: 'fixed', left: spot?.left ?? 0, top: spot?.top ?? 0, minWidth: Math.max(LEAST, width ?? 0), visibility: spot ? undefined : 'hidden', transformOrigin: align === 'right' ? 'top right' : 'top left' }}
        >
          {items.map((it) =>
            'separator' in it ? (
              <div key={it.key} className="rkc-menu-gap" role="separator" />
            ) : (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                className={`rkc-calm-item rkc-menu-item${it.disabled ? ' is-off' : ''}`}
                data-testid={`${testID}-${it.key}`}
                onClick={() => {
                  onClose();
                  it.onSelect();
                }}
              >
                {iconOf(it.icon, !!it.danger, it.lead ? 'primary' : it.iconTone)}
                <span className={`rkc-calm-t is-menu rkc-menu-words${it.danger ? ' is-danger' : it.iconTone === 'warning' ? ' is-caution' : ''}${it.lead ? ' is-bold' : ''}`}>{it.label}</span>
                {some && it.shortcut ? <span className="rkc-calm-t is-small is-subtle">{it.shortcut}</span> : null}
              </button>
            ),
          )}
        </div>
      </div>
    </Modal>
  );
}

export interface GlassMenuButtonProps {
  /** The button's icon. Default the three dots. */
  icon?: IconSource;
  items: MenuItem[];
  /** 'sm' 32 px, 'md' 38 px, 'lg' 44 px (a thumb's size: the plus of a phone's page). Default 'md'. */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Kept for PearKit's MenuButton; the button here is always the round glass one. */
  variant?: string;
  label?: string;
  tooltip?: string;
  align?: 'left' | 'right';
  width?: number;
  disabled?: boolean;
  accessibilityLabel?: string;
  className?: string;
  testID?: string;
}

const BUTTON = { xs: 28, sm: 32, md: 38, lg: 44 } as const;

/** A round glass button with its menu under it. */
export function MenuButton({ icon = 'more', items, size = 'md', tooltip, align = 'right', width, disabled, accessibilityLabel, className, testID }: GlassMenuButtonProps) {
  const [at, setAt] = useState<MenuAnchor | undefined>();
  const px = BUTTON[size];
  const name = icon === 'add' ? 'plus-solid' : icon;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? tooltip ?? 'Menu'}
        accessibilityState={{ expanded: !!at, disabled: !!disabled }}
        disabled={disabled}
        hitSlop={px < 44 ? Math.ceil((44 - px) / 2) : 0}
        testID={testID}
        className={cn(className)}
        {...({ title: tooltip } as object)}
        onPress={(e) => {
          const r = (e as unknown as { currentTarget?: Element }).currentTarget?.getBoundingClientRect?.();
          setAt(r ? { x: align === 'right' ? r.right : r.left, y: r.bottom + 6 } : { x: 0, y: 0 });
        }}
      >
        {({ pressed }) => (
          <View
            className={cn('items-center justify-center rounded-full', pressed || at ? 'bg-overlay/[0.2]' : 'bg-overlay/[0.1]')}
            style={{ width: px, height: px, boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.12), inset 0px -1px 1.5px rgba(0,0,0,0.22), 0px 1px 2px rgba(0,0,0,0.2)' } as never}
          >
            {typeof name === 'string' ? <Icon name={name as never} solid size={Math.round(px * 0.45)} tone="foreground" /> : (name as React.ReactNode)}
          </View>
        )}
      </Pressable>
      <Menu open={!!at} onClose={() => setAt(undefined)} items={items} align={align} anchor={at} width={width} testID={testID ? `${testID}-menu` : undefined} />
    </>
  );
}
