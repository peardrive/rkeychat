/**
 * PearKit's Dialog, made to sit inside the screen. Same props, three rules added:
 *
 * 1. **It stands in the part of the screen that is really visible** (screenFit): under the phone's top zone, above
 *    the home bar, and above the keyboard while one is up. Heard 2026-12-11: "this is way up underneath the header.
 *    I can't actually see the X and the title ... it's not properly sitting inside the screen space."
 * 2. **The title with its X, and the buttons, do not scroll.** Only the body between them does. A long dialog used
 *    to scroll as one piece, so its title left at the top and its buttons waited under the fold.
 * 3. **The field being typed in stays in view.** When the keyboard comes up the dialog gets shorter and the body
 *    scrolls to the field. Heard the same day: "the keyboard is covering up where I'm typing ... this should just
 *    squeeze up above the keyboard. It should never go over top of the content ... this is a high anxiety situation
 *    for someone to be in."
 *
 * Two small additions for processes: `step` writes "Step 2 of 4" under the title (pinned with it), and
 * `actionsLayout="stack"` puts the buttons one under the other, full width, for three answers that are sentences.
 *
 * vite.config.ts puts this in place of PearKit's own Dialog wherever it is imported, in the app and inside PearKit,
 * so every dialog follows the rules without being touched. Staged here until it moves into PearKit.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { Modal, Platform, Pressable, ScrollView, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { vars } from 'nativewind';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';
import { useTheme } from '../../../../pearkit--projects-shell/src/theme/ThemeProvider';
import { themeToCssVariables } from '../../../../pearkit--projects-shell/src/theme/createTheme';
import { IconButton } from '../../../../pearkit--projects-shell/src/components/IconButton/IconButton';
import { Text } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import { renderIcon, type IconSource } from './Icon';
import { fitRoom, showFieldIn, useScreenFit } from './screenFit';

export interface DialogProps {
  open: boolean;
  /** Called on backdrop press, Escape (web) and the close button. */
  onClose?: () => void;
  title?: string;
  description?: string;
  /** Icon in a tinted tile beside the title. */
  icon?: IconSource;
  children?: React.ReactNode;
  /** Footer buttons. They stay in view while the body scrolls. */
  actions?: React.ReactNode;
  /** Panel width in px. Default 420. */
  width?: number;
  /** Close on backdrop press. Default true. */
  dismissable?: boolean;
  /** Hide the × button. */
  hideCloseButton?: boolean;
  /** Where this dialog is in a process: "Step 2 of 4" under the title. `index` counts from 0. */
  step?: { index: number; count: number };
  /** `row` (default): the buttons side by side at the right. `stack`: one under the other, full width. */
  actionsLayout?: 'row' | 'stack';
  className?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Under this window width a dialog takes the phone's measures: less air at the sides, a bigger X. */
const NARROW = 640;

export function Dialog({
  open,
  onClose,
  title,
  description,
  icon,
  children,
  actions,
  width = 420,
  dismissable = true,
  hideCloseButton,
  step,
  actionsLayout = 'row',
  className,
  style,
  testID,
}: DialogProps) {
  const theme = useTheme();
  const themeVars = useMemo(() => vars(themeToCssVariables(theme)), [theme]);
  const { width: w } = useWindowDimensions();
  const narrow = w < NARROW;
  const edges = useScreenFit(open);
  const room = fitRoom(edges, { gap: narrow ? 12 : 24 });
  // a page gives its measures; anywhere else the frame is simply the whole layer
  const framed = edges.height > 0;
  const body = useRef<React.ComponentRef<typeof ScrollView>>(null);

  // Escape closes on web / Electron.
  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof window === 'undefined' || !onClose) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // The field that has the keyboard is brought into the body's view: when it takes the focus, and again each time
  // the room changes (the keyboard arriving, its suggestion bar, a turn of the phone).
  useEffect(() => {
    if (!open || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const box = () => (body.current as unknown as { getScrollableNode?: () => HTMLElement } | null)?.getScrollableNode?.() ?? null;
    const show = () => showFieldIn(box(), document.activeElement);
    const timers = [setTimeout(show, 60), setTimeout(show, 350)];
    const onFocus = () => { timers.push(setTimeout(show, 60), setTimeout(show, 350)); };
    document.addEventListener('focusin', onFocus);
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener('focusin', onFocus);
    };
  }, [open, room.maxHeight, room.top]);

  // a new step of a process starts at its top, not where the step before was left
  const stepAt = step?.index;
  useEffect(() => {
    if (!open || stepAt === undefined) return;
    (body.current as unknown as { scrollTo?: (o: object) => void } | null)?.scrollTo?.({ y: 0, animated: false });
  }, [open, stepAt]);

  // a dialog that can be closed always shows its X, with a title or without (the agent's page had none: a dead end)
  const head = title || icon || (onClose && !hideCloseButton);
  // while typing in a short room the description gives its lines to the body: the title and the X stay
  const tight = room.typing && room.maxHeight < 460;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1" style={themeVars}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          className="absolute inset-0 bg-black/60"
          onPress={dismissable ? onClose : undefined}
          focusable={false}
        />
        <View
          // the prop, not only the style: react-native-web does not read pointerEvents from a style here, and the
          // frame covered the backdrop, so a tap outside a tall dialog did nothing (Guy's note 2026-12-15: "I actually
          // can't get out of this")
          pointerEvents="box-none"
          className={cn('items-center justify-center', !framed && 'flex-1')}
          style={[
            { pointerEvents: 'box-none', paddingHorizontal: narrow ? 12 : 24, paddingTop: room.padTop, paddingBottom: room.padBottom } as ViewStyle,
            framed ? ({ position: 'absolute', left: 0, right: 0, top: room.top, height: room.frame } as ViewStyle) : null,
          ]}
        >
          <View
            accessibilityRole={Platform.OS === 'web' ? ('dialog' as never) : undefined}
            aria-modal
            aria-label={title}
            testID={testID}
            className={cn('w-full overflow-hidden rounded-xl border border-overlay/10 bg-pane', className)}
            style={[{ maxWidth: width, maxHeight: framed ? room.maxHeight : '100%', boxShadow: '0px 30px 70px 0px rgba(0,0,0,0.55)' } as ViewStyle, style]}
          >
            {head ? (
              <View className={cn('shrink-0 flex-row items-start gap-3 px-5 pt-5', tight ? 'pb-2' : 'pb-3')} testID="dialog-head">
                {icon ? (
                  <View className="h-10 w-10 items-center justify-center rounded-lg border border-primary/25 bg-primary/10">
                    {renderIcon(icon, { size: 20, tone: 'primary-text' })}
                  </View>
                ) : null}
                <View className="min-w-0 flex-1 gap-1 pt-0.5">
                  {title ? <Text variant="title" accessibilityRole="header">{title}</Text> : null}
                  {description && !tight ? <Text variant="caption" tone="muted" className="leading-[17px]">{description}</Text> : null}
                  {step ? (
                    <Text variant="micro" tone="muted" className="pt-0.5" style={{ fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' }} testID="dialog-step">
                      {`Step ${step.index + 1} of ${step.count}`}
                    </Text>
                  ) : null}
                </View>
                {onClose && !hideCloseButton ? (
                  <IconButton
                    icon="close"
                    size={narrow ? 'md' : 'sm'}
                    variant={narrow ? 'subtle' : 'ghost'}
                    accessibilityLabel="Close"
                    onPress={onClose}
                    className={narrow ? '-mr-2 -mt-2' : '-mr-1.5 -mt-1'}
                  />
                ) : null}
              </View>
            ) : null}
            {React.Children.count(children) > 0 ? (
              <ScrollView
                ref={body}
                className="shrink"
                showsVerticalScrollIndicator={false}
                contentContainerClassName={cn('gap-4 px-5', head ? 'pt-1' : 'pt-5', actions ? 'pb-4' : 'pb-5')}
                keyboardShouldPersistTaps="handled"
                testID="dialog-body"
              >
                {children}
              </ScrollView>
            ) : null}
            {actions ? (
              <View
                className={cn(
                  'shrink-0 border-t border-overlay/[0.07] px-5',
                  tight ? 'py-2' : 'py-3',
                  actionsLayout === 'stack' ? 'gap-2' : 'flex-row flex-wrap justify-end gap-2',
                )}
                testID="dialog-actions"
              >
                {actions}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}
