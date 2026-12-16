/**
 * More words on the screen, without losing who is talking (Guy, 2026-12-16: "a proposal separately on how to get the
 * text as wide as possible in the view ... 5 different options on how to get as much text as possible without losing
 * who's in the conversation and which agents are talking and which chats are mine and which chats are the agents or
 * the other people in the conversation ... how should we make the style and aesthetic continue to be in line with
 * everything else").
 *
 * The proposal `wide` (proposals/registry.ts). Each option draws a message through MessageList's own `renderMessage`,
 * so the list, its scrolling and its asks stay PearKit's; only the row is drawn here, the same way in all five:
 * whose it is (a person's colour, an agent's green and robot, mine in the brand's colour on the right side), the
 * words 10% bigger, and as little as possible beside them.
 *  1 Name line  (his words): a name line over each run, no avatar column, the bubble edge to edge.
 *  2 Inline     (IRC, a terminal): the name is the first word of the line, nothing above or beside.
 *  3 Stripe     (a ledger, email quoting): no bubble; a thin stripe of the author's colour down the edge of a run.
 *  4 Wash       (a highlighter on paper): each run a full-bleed band washed in its author's colour, the name a tag
 *               in its corner.
 *  5 Margin     (a book's marginalia): a hairline gutter holds the author's initial (an agent's robot) once a run.
 * A press on a message replies to it; a press on a name opens the profile, as in the list today.
 */
import React from 'react';
import { Pressable, View } from 'react-native';
import { AgentMark, Avatar, MarkdownText, Text, cn, useTheme, type ChatMessage } from '../kit';

/** A person's own colour: steady for a name; never the brand's green, which is the agents'. */
const PEOPLE = ['#f2a35e', '#6fb6ff', '#e98bd0', '#f0d35b', '#8fd6c8', '#b9a3ff', '#ff8f8f'];
// colours as hex: React Native Web drops a colour written with a CSS variable
export function colorOf(name: string, agent: boolean, primary = '#a3d93a'): string {
  if (agent) return primary;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PEOPLE[h % PEOPLE.length]!;
}
const alpha = (c: string, a: number) => `${c.slice(0, 7)}${Math.round(a * 255).toString(16).padStart(2, '0')}`;
const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export interface WideRowProps {
  m: ChatMessage;
  mine: boolean;
  /** The first message of a run by one author: where a name goes. */
  first: boolean;
  /** The last of a run: where a time goes. */
  last: boolean;
  option: number;
  onAuthorPress?: (name: string) => void;
  onReply?: (m: ChatMessage) => void;
  onLinkPress?: (url: string) => void;
}

/** The author's mark, small: the robot for an agent, the picture for a person. */
function Mark({ m, size }: { m: ChatMessage; size: number }) {
  return m.author.agent ? <AgentMark size={size} /> : <Avatar seed={m.author.name} size={size} label={m.author.name.slice(0, 1).toUpperCase()} />;
}

function Name({ m, mine, onPress, className }: { m: ChatMessage; mine: boolean; onPress?: (n: string) => void; className?: string }) {
  const primary = useTheme().colors.primary;
  return (
    <Pressable onPress={() => onPress?.(m.author.name)} accessibilityRole="button" accessibilityLabel={`${m.author.name}'s profile`} hitSlop={6} className={className}>
      <Text variant="caption" weight="bold" style={{ color: mine ? primary : colorOf(m.author.name, !!m.author.agent, primary) }}>
        {mine ? 'You' : m.author.name}
      </Text>
    </Pressable>
  );
}

const Words = ({ m, onLinkPress, tone }: { m: ChatMessage; onLinkPress?: (u: string) => void; tone?: 'foreground' }) =>
  m.redacted ? (
    <Text variant="body" tone="subtle" className="italic">Message removed</Text>
  ) : (
    <View className="rkc-wide-big">
      <MarkdownText text={m.text} onLinkPress={onLinkPress} tone={tone} softBreaks />
    </View>
  );

export function WideRow({ m, mine, first, last, option, onAuthorPress, onReply, onLinkPress }: WideRowProps) {
  const primary = useTheme().colors.primary;
  const color = mine ? primary : colorOf(m.author.name, !!m.author.agent, primary);
  const press = { onLongPress: () => onReply?.(m), delayLongPress: 350, accessibilityHint: 'Press and hold to reply' } as const;
  const when = last ? <Text variant="micro" tone="subtle" className={cn('mt-0.5', mine && 'text-right')}>{time(m.ts)}</Text> : null;

  if (option === 2) {
    // the name is the first word; mine on a faint band of the brand's colour, the whole width
    return (
      <Pressable {...press} testID="wide-row" className={cn('px-2 py-[3px]', first && 'mt-1.5')} style={mine ? { backgroundColor: alpha(primary, 0.08) } : undefined}>
        <View className="flex-row flex-wrap items-baseline" style={{ columnGap: 6 }}>
          {first ? (
            <View className="flex-row items-center" style={{ gap: 4 }}>
              {m.author.agent ? <AgentMark size={14} /> : null}
              <Name m={m} mine={mine} onPress={onAuthorPress} />
            </View>
          ) : null}
        </View>
        <Words m={m} onLinkPress={onLinkPress} />
      </Pressable>
    );
  }

  if (option === 3) {
    // a stripe down the edge of a run: theirs on the left, mine on the right; no bubble
    return (
      <Pressable {...press} testID="wide-row" className={cn('flex-row', first ? 'mt-2.5' : 'mt-0.5')}>
        <View className="min-w-0 flex-1" style={mine ? { marginLeft: 16, marginRight: 4, backgroundColor: alpha(primary, 0.07), borderRightWidth: 3, borderColor: color, borderTopLeftRadius: 10, borderBottomLeftRadius: 10, paddingHorizontal: 10, paddingVertical: 4 } : { marginLeft: 4, marginRight: 4, borderLeftWidth: 3, borderColor: color, paddingLeft: 9, paddingVertical: 2 }}>
          {first ? (
            <View className={cn('mb-0.5 flex-row items-center', mine && 'justify-end')} style={{ gap: 5 }}>
              {m.author.agent ? <AgentMark size={14} /> : null}
              <Name m={m} mine={mine} onPress={onAuthorPress} />
            </View>
          ) : null}
          <Words m={m} onLinkPress={onLinkPress} />
          {when}
        </View>
      </Pressable>
    );
  }

  if (option === 4) {
    // a full-bleed band washed in the author's colour; the name a tag in its top corner
    return (
      <Pressable {...press} testID="wide-row" style={{ backgroundColor: alpha(color, mine ? 0.1 : 0.07), borderTopWidth: first ? 1 : 0, borderColor: alpha(color, 0.22) }} className={cn('px-2.5', first ? 'mt-1.5 pt-1.5' : 'pt-0.5', last ? 'pb-1.5' : 'pb-0.5')}>
        {first ? (
          <View className={cn('mb-1 flex-row', mine ? 'justify-end' : 'justify-start')}>
            <View className="flex-row items-center rounded-full px-2 py-0.5" style={{ gap: 4, backgroundColor: alpha(color, 0.18) }}>
              {m.author.agent ? <AgentMark size={13} /> : null}
              <Name m={m} mine={mine} onPress={onAuthorPress} />
            </View>
          </View>
        ) : null}
        <Words m={m} onLinkPress={onLinkPress} />
        {when}
      </Pressable>
    );
  }

  if (option === 5) {
    // a hairline gutter: the author's mark once a run and a thin line down it; mine on the right
    const gutter = (
      <View style={{ width: 22, alignItems: 'center' }}>{first ? <Mark m={m} size={18} /> : null}</View>
    );
    return (
      <Pressable {...press} testID="wide-row" className={cn('flex-row px-1', first && 'mt-2')}>
        {!mine ? gutter : null}
        <View className="min-w-0 flex-1 px-2" style={mine ? { borderRightWidth: 1.5, borderColor: alpha(color, 0.5) } : { borderLeftWidth: 1.5, borderColor: alpha(color, 0.5) }}>
          {first && !mine ? <Name m={m} mine={mine} onPress={onAuthorPress} /> : null}
          <Words m={m} onLinkPress={onLinkPress} />
          {when}
        </View>
        {mine ? gutter : null}
      </Pressable>
    );
  }

  // 1, Name line: the name line over a run, no avatar column; theirs from the left edge, mine to the right
  return (
    <View testID="wide-row" className={cn(first ? 'mt-2.5' : 'mt-1')} style={{ paddingLeft: mine ? 16 : 6, paddingRight: mine ? 6 : 12 }}>
      {first && !mine ? (
        <View className="mb-1 flex-row items-center" style={{ gap: 6, paddingLeft: 2 }}>
          <Mark m={m} size={18} />
          <Name m={m} mine={mine} onPress={onAuthorPress} />
        </View>
      ) : null}
      <Pressable {...press} className={cn('rounded-2xl px-3 py-2', mine ? 'self-end' : 'self-start')} style={{ maxWidth: '100%', backgroundColor: mine ? alpha(primary, 0.2) : 'rgba(255,255,255,.065)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.07), 0 6px 16px -8px rgba(0,0,0,.6)' } as object}>
        <Words m={m} onLinkPress={onLinkPress} />
      </Pressable>
      {when}
    </View>
  );
}

/** The 10% larger words, on while the proposal is open. */
export const WIDE_CSS = '.rkc-wide-big{zoom:1.1}';
