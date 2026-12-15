/**
 * Names in a message (staged for PearKit; the mentions proposal, Guy 2026-12-15: "a clear change in color or
 * boldness or style ... Maybe have the name an actual button PearKit style in the middle of the message").
 *
 * - `MentionTextContext`: a message row asks it for each run of plain words (between the Markdown marks) drawn with
 *   their names; without a provider (or when it answers null) the words stay as they are. The app decides what a
 *   name is and what a press does.
 * - `MentionPill`: one name inside a line of words. Looks: `pill` (a small embossed button), `ink` (bold, the brand
 *   colour), `mark` (a highlighter behind the name), `face` (the face, then the name). `self` is the reader's own name,
 *   in gold. It sits in the line like a word and wraps with it.
 */
import React, { createContext } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Text } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';

export type MentionRender = (text: string, mine: boolean) => React.ReactNode | null;
export const MentionTextContext = createContext<MentionRender | null>(null);

export type MentionLook = 'pill' | 'ink' | 'mark' | 'face';
export interface MentionPillProps {
  label: string;
  look?: MentionLook;
  /** The reader's own name: gold. */
  self?: boolean;
  /** Greyed: asleep, or not in the project yet. */
  faint?: boolean;
  /** Before the label: a face, a group bubble, a status dot. */
  leading?: React.ReactNode;
  /** After the label: a status dot. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  testID?: string;
}

const web = Platform.OS === 'web';
const inline = web ? ({ display: 'inline-flex', verticalAlign: 'bottom' } as object) : {};
const emboss = { boxShadow: 'inset 0px 1px 1px rgba(255,255,255,0.14), inset 0px -1px 1px rgba(0,0,0,0.22), 0px 1px 1.5px rgba(0,0,0,0.18)' } as object;

export function MentionPill({ label, look = 'pill', self, faint, leading, trailing, onPress, testID }: MentionPillProps) {
  const tone = self ? 'warning' : 'primary-text';
  if (look === 'ink') {
    return (
      <Text variant="body" weight="bold" tone={tone} onPress={onPress} accessibilityRole={web ? 'link' : 'button'} testID={testID} style={[{ opacity: faint ? 0.6 : 1 }, web ? ({ cursor: 'pointer' } as object) : null]}>
        {label}
      </Text>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      // a link, not a button: it sits inside the message's own button (a button in a button is not allowed)
      accessibilityRole={web ? 'link' : 'button'}
      accessibilityLabel={label}
      testID={testID}
      className={cn(
        'flex-row items-center gap-1',
        look === 'mark' ? 'rounded-[4px] px-[3px]' : 'rounded-full px-1.5',
        look === 'mark' ? (self ? 'bg-warning/25' : 'bg-primary/[0.18]') : self ? 'bg-warning/20' : 'bg-primary/[0.20]',
        look === 'face' && 'pl-0.5',
      )}
      style={[inline, { marginVertical: 1, opacity: faint ? 0.6 : 1 }, look === 'pill' || look === 'face' ? emboss : null] as never}
    >
      {leading ? <View>{leading}</View> : null}
      <Text variant="body" weight="bold" tone={tone} numberOfLines={1} style={{ lineHeight: 19 }}>
        {label}
      </Text>
      {trailing ? <View>{trailing}</View> : null}
    </Pressable>
  );
}
