/**
 * Staged here from PearKit (Dock.web.tsx and DockButton.tsx, unchanged but for the imports and `badgeTone`) until
 * rKeyChat moves from feat/chat-shell to develop; PearKit's develop gets the same `badgeTone` (see its PR), then
 * kit.ts takes PearKit's own Dock again and this file goes. On develop the default comes from the theme
 * (`tones.badge`, PearKit PR #54); feat/chat-shell's theme has no tones, so here it is `warning` unless one is given.
 *
 * `badgeTone` (Guy, 2026-12-07, a dev-page note: "the notification for things that need to be dealt with is dark
 * red, and it should just be a light orange or yellow, because a dark red looks scary ... a light orange or a yellow
 * just says hey, come check this out"): the tone of an item's count. Default 'warning' (it was 'danger'; Guy: "That's a bad color choice").
 */
import React from 'react';
import { Platform, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { CountBadge, DOCK_SIZES, Text, cn, embossPad, renderIcon, useTheme, withAlpha, type DockProps as KitDockProps, type DockItem as KitDockItem, type IconSource, type StatusTone } from 'pearkit';

export interface DockItem extends KitDockItem {
  /** The tone of the count as a soft pill. Without it, the iOS count: solid red, white number. */
  badgeTone?: StatusTone;
}
export interface DockProps extends Omit<KitDockProps, 'items'> {
  items: DockItem[];
  /** The floating bar: its distance above the bottom edge, before the inset. Default 12. */
  lift?: number;
  /** The floating bar: the room left and right of it. Default 16. */
  side?: number;
}

export interface DockButtonProps {
  icon: IconSource;
  label: string;
  /** The chosen one: lifted a little more, the icon in the primary. */
  active?: boolean;
  badge?: number;
  /** The tone of the count as a soft pill. Without it, the iOS count: solid red, white number. */
  badgeTone?: StatusTone;
  onPress: () => void;
  accessibilityLabel?: string;
  /** Height of the button. Default 48. */
  height?: number;
  /** Size of the icon. Default 20. */
  iconSize?: number;
  /** Least width of the button. Default 64. */
  minWidth?: number;
  /** The name under the icon. Default true. */
  showLabel?: boolean;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * One place in the dock: a filled, embossed icon with its name under it, on a pad that stands a little proud
 * of the glass, lit from above. The chosen one is lifted more and its icon is painted in the primary.
 */
/** iOS's system red: the colour of an app icon's count on an iPhone. */
const IOS_RED = '#FF3B30';

/**
 * The count the way iOS draws it on an app icon (Guy, 2026-12-07: "Make the backdrop ... solid and turn it red again
 * ... and then make the number white ... the exact thing iOS does"): a solid red disc, a white bold number, round
 * for one digit and a pill for more. The colours are the theme's `badge` and `badge-foreground` when it has them.
 */
function IOSBadge({ value, bg, fg }: { value: number; bg: string; fg: string }) {
  const text = value > 99 ? '99+' : String(value);
  return (
    <View
      pointerEvents="none"
      className="absolute items-center justify-center"
      style={{ top: -6, right: -9, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: text.length > 1 ? 5 : 0, backgroundColor: bg }}
    >
      <Text weight="semibold" numberOfLines={1} style={{ color: fg, fontSize: 12, lineHeight: 15, fontVariant: ['tabular-nums'] }}>
        {text}
      </Text>
    </View>
  );
}

export function DockButton({ icon, label, active, badge, badgeTone, onPress, accessibilityLabel, height = 48, iconSize = 20, minWidth = 64, showLabel = true, className, style }: DockButtonProps) {
  const web = Platform.OS === 'web';
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!active }}
      aria-selected={!!active}
      className={cn('items-center justify-center gap-0.5 rounded-full px-3', !active && 'hover:opacity-90 active:opacity-80', web && 'cursor-pointer select-none', className)}
      style={[{ height, minWidth }, active ? embossPad(theme, { active }, web) : null, style]}
    >
      <View className="relative">
        {renderIcon(icon, { size: iconSize, tone: active ? 'primary' : 'icon-strong', emboss: true })}
        {badge ? (
          badgeTone ? (
            <CountBadge value={badge} tone={badgeTone} max={99} className="absolute -right-2.5 -top-1.5" />
          ) : (
            <IOSBadge value={badge} bg={(theme.colors as Record<string, string>).badge ?? IOS_RED} fg={(theme.colors as Record<string, string>)['badge-foreground'] ?? '#ffffff'} />
          )
        ) : null}
      </View>
      {showLabel ? (
        <Text variant="micro" weight={active ? 'bold' : 'semibold'} tone={active ? 'foreground' : 'muted'} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

/**
 * The dock at the bottom: the places of the app. By default one wide floating pill, like the Photos tab pill on
 * an iPhone, with the page showing through it blurred (`backdrop-filter`, as PearDrive's bars). With
 * `placement="edge"` it is a bar the width of the screen, fixed to the bottom edge. `size="lg"` is a little taller
 * with clearly bigger icons, and `labels={false}` leaves the icons alone.
 */
export function Dock({ items, value, onChange, inset = 0, placement = 'float', size = 'md', labels = true, lift = 12, side = 16, className, style }: DockProps) {
  const theme = useTheme();
  const measures = DOCK_SIZES[size];
  const buttons = items.map((it) => (
    <DockButton key={it.key} icon={it.icon} label={it.label} badge={it.badge} badgeTone={it.badgeTone} active={it.key === value} onPress={() => onChange(it.key)} height={measures.height} iconSize={measures.icon} minWidth={measures.minWidth} showLabel={labels} />
  ));
  if (placement === 'edge') {
    // A bar fixed to the bottom edge: the glass runs the whole width and down behind the home bar's inset.
    const bar = {
      backgroundColor: withAlpha(theme.colors.pane, 0.78),
      backdropFilter: 'blur(22px) saturate(1.5)',
      WebkitBackdropFilter: 'blur(22px) saturate(1.5)',
      boxShadow: 'inset 0px 1px 0px rgba(255,255,255,0.07), 0px -10px 28px rgba(0,0,0,0.35)',
      paddingBottom: typeof inset === 'number' ? 6 + inset : `calc(6px + ${inset})`,
    } as unknown as ViewStyle;
    return (
      <View accessibilityRole="tablist" className={cn('absolute inset-x-0 bottom-0 z-10 flex-row items-center justify-around border-t border-overlay/[0.1] px-3 pt-1.5', className)} style={[bar, style as ViewStyle]}>
        {buttons}
      </View>
    );
  }
  // One bar (Guy, 2026-12-08: "one long oval ... a bar with rounded ends across ... a little bit tighter in, so that
  // there's extra space all the way to the right and all the way to the left ... a little bit translucent so you can
  // tell that there's something behind that dock ... the same style as these buttons ... the nice little emboss and
  // the slight drop shadow"): the pad's emboss on the whole bar, the page showing through it blurred, and only the
  // chosen place raised inside it. Nothing under it: the page scrolls behind.
  const pad = embossPad(theme, {}, true) as ViewStyle & { backgroundImage?: string; boxShadow?: string };
  const glass = {
    backgroundColor: withAlpha(theme.colors.pane, 0.96),
    backgroundImage: pad.backgroundImage,
    backdropFilter: 'blur(28px) saturate(1.4)',
    WebkitBackdropFilter: 'blur(28px) saturate(1.4)',
    boxShadow: 'inset 0px 1px 1.5px rgba(255,255,255,0.12), inset 0px -1px 1.5px rgba(0,0,0,0.3), 0px 10px 26px rgba(0,0,0,0.5), 0px 2px 6px rgba(0,0,0,0.35)',
  } as unknown as ViewStyle;
  const bottom = typeof inset === 'number' ? ({ paddingBottom: lift + inset } as ViewStyle) : ({ paddingBottom: `calc(${lift}px + ${inset})` } as unknown as ViewStyle);
  return (
    <View pointerEvents="box-none" className={cn('absolute inset-x-0 bottom-0 z-50', className)} style={[bottom, { paddingHorizontal: side }, style as ViewStyle]}>
      <View accessibilityRole="tablist" className="flex-row items-center justify-between rounded-full p-1.5" style={glass}>
        {buttons}
      </View>
    </View>
  );
}
