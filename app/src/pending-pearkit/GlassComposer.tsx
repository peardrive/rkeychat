/**
 * The field on the glass pages (Guy, 2026-12-16: "we put it inside the message block like the text field input ... we
 * get a little bit of space back on the right and basically where the attachment button is now ... a microphone
 * button that is our speech to text").
 *
 * Fixed the same day after his note and PearKit's guide (AddMenu/USING.md, "where it sits"): the row is the field,
 * the mic and Send, all one height (H, a little under the dock's, so the dock stands out); the field is one line
 * until more is typed, dark glass ("glassy while being black"), and the add button sits bare inside its right end
 * (`add`: PearKit's AddStack, no round button of its own). A long message grows the field to ten lines and then
 * scrolls inside it.
 *
 * PearKit's Composer (pearkit--projects-shell, Chat/Composer.tsx) with places it does not have yet: `add`, at
 * the right end of the field itself (the add button); `above`, over the row (the words while you talk, the fixes); and
 * `send`, which can take the place of the Send button (a mic while the field is empty, proposal `speak` option 3).
 * Send is the glass composer's own button (`.rkc-send`, `data-ready` once there is something to send), so the
 * proposal `buttons` can dress it. Staged until PearKit's Composer grows these.
 */
import React, { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Icon, IconButton, Text, cn, useTheme } from '../kit';

const LINE = 22;
/** The row's height: the field's one line, the mic and Send (the dock is 62). */
export const COMPOSER_H = 44;

export interface GlassComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  sending?: boolean;
  placeholder?: string;
  replyTo?: { name: string; text: string } | null;
  onCancelReply?: () => void;
  maxLines?: number;
  disabled?: boolean;
  /** The add button, inside the field at its right end (PearKit's AddStack). */
  add?: ReactNode;
  /** After the field, before Send. */
  trailing?: ReactNode;
  /** Over the row: what is being said, the fixes. */
  above?: ReactNode;
  /** In place of the field (a record bar). */
  field?: ReactNode;
  /** In place of Send. */
  send?: ReactNode;
  /** Something waits to go besides the words (picked files): Send is ready with an empty field. */
  ready?: boolean;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

/** The glass composer's round button: the size of Send, dressed by the proposal `buttons` (`.rkc-gbtn`). */
export function GlassRoundButton({ children, onPress, label, testID, active, disabled, size = COMPOSER_H, className, ...rest }: { children: ReactNode; onPress?: () => void; label: string; testID?: string; active?: boolean; disabled?: boolean; size?: number; className?: string } & Record<string, unknown>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      className={cn('rkc-gbtn rkc-glass-dark items-center justify-center rounded-full', Platform.OS === 'web' && 'cursor-pointer select-none', disabled && 'opacity-40', className)}
      style={{ width: size, height: size }}
      {...rest}
    >
      {children}
    </Pressable>
  );
}

export const GlassComposer = React.forwardRef<React.ComponentRef<typeof TextInput>, GlassComposerProps>(function GlassComposer(
  { value, onChangeText, onSend, sending, placeholder = 'Message', replyTo, onCancelReply, maxLines = 10, disabled, add, trailing, above, field, send: sendSlot, ready, className, style },
  ref,
) {
  const theme = useTheme();
  const [height, setHeight] = useState(LINE);
  const [focused, setFocused] = useState(false);
  const inner = useRef<React.ComponentRef<typeof TextInput>>(null);
  const web = Platform.OS === 'web';
  const touch = !web || !!(globalThis as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia?.('(pointer: coarse)').matches;
  const fontSize = touch ? 17 : 15;
  const min = COMPOSER_H;
  const can = (!!value.trim() || !!ready) && !sending && !disabled;
  // the field grows with what is typed, up to maxLines, then scrolls inside itself: measured on the text area itself
  // (a hidden copy of the words measured wrong, and a long message stayed two lines tall: Guy's note, 2026-12-16)
  useLayoutEffect(() => {
    const el = inner.current as unknown as HTMLTextAreaElement | null;
    if (!web || !el || typeof el.scrollHeight !== 'number') return;
    const was = el.style.height;
    el.style.height = '0px';
    const full = el.scrollHeight;
    el.style.height = was;
    const next = Math.max(LINE, Math.min(maxLines * LINE, Math.ceil(full / LINE) * LINE));
    setHeight(next);
    if (full > next) el.scrollTop = el.scrollHeight;
  }, [value, maxLines, web]);
  const send = () => {
    if (!can) return;
    onSend();
    inner.current?.focus();
  };

  return (
    <View className={cn('bg-transparent', className)} style={style}>
      {replyTo ? (
        <View className="flex-row items-center gap-2 px-3 pt-2">
          <View className="flex-1 border-l-2 border-primary/60 pl-2">
            <Text variant="micro" weight="semibold" tone="primary-text">Replying to {replyTo.name}</Text>
            <Text variant="micro" tone="muted" numberOfLines={1}>{replyTo.text}</Text>
          </View>
          {onCancelReply ? <IconButton icon="close" size="xs" accessibilityLabel="Cancel the reply" onPress={onCancelReply} /> : null}
        </View>
      ) : null}
      {above}
      <View className="flex-row items-end gap-2" style={{ paddingHorizontal: 2, paddingTop: 8, paddingBottom: 4 }}>
        {field ?? (
          <View
            className={cn('rkc-glass-dark min-w-0 flex-1 flex-row items-end', disabled && 'opacity-50')}
            style={{ minHeight: min, borderRadius: min / 2, paddingLeft: 16, paddingRight: add ? 2 : 14, borderWidth: 1, borderColor: focused ? 'rgb(var(--pk-primary) / .5)' : 'transparent' } as ViewStyle}
          >
            <View className="min-w-0 flex-1" style={{ paddingVertical: (min - 2 - LINE) / 2 }}>
              <TextInput
                ref={(node) => {
                  inner.current = node;
                  if (typeof ref === 'function') ref(node);
                  else if (ref) ref.current = node;
                }}
                value={value}
                onChangeText={onChangeText}
                placeholder={placeholder}
                placeholderTextColor={theme.colors.subtle}
                accessibilityLabel={placeholder}
                multiline
                editable={!disabled}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onKeyPress={
                  web && !touch
                    ? (e) => {
                        const k = e.nativeEvent as unknown as { key: string; shiftKey?: boolean; isComposing?: boolean };
                        if (k.key === 'Enter' && !k.shiftKey && !k.isComposing) {
                          (e as unknown as { preventDefault: () => void }).preventDefault();
                          send();
                        }
                      }
                    : undefined
                }
                className="w-full min-w-0 p-0 text-foreground"
                textAlignVertical="top"
                style={[
                  { height, lineHeight: LINE, fontSize, fontFamily: theme.fonts.web } as TextStyle,
                  web ? ({ outlineStyle: 'none', resize: 'none', overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' } as unknown as TextStyle) : null,
                ]}
              />
            </View>
            {add ? <View style={{ height: min - 2, justifyContent: 'center' }}>{add}</View> : null}
          </View>
        )}
        {trailing}
        {sendSlot ?? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={sending ? 'Sending' : 'Send'}
            accessibilityState={{ disabled: !can, busy: !!sending }}
            onPress={send}
            disabled={!can}
            testID="glass-send"
            className={cn('rkc-send items-center justify-center rounded-full bg-primary', web && 'cursor-pointer select-none', !can && 'opacity-60')}
            style={{ width: min, height: min }}
            {...({ dataSet: can ? { ready: '' } : {} } as object)}
          >
            <Icon name="arrow-up" size={22} tone={can ? 'primary-foreground' : 'icon-strong'} />
          </Pressable>
        )}
      </View>
    </View>
  );
}) as React.ForwardRefExoticComponent<GlassComposerProps & React.RefAttributes<React.ComponentRef<typeof TextInput>>>;
