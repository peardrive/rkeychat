/**
 * A conversation's messages: PearKit's list (the staged FeedList: PearKit's MessageList with one rule for where the
 * conversation stands, ../pending-pearkit/feedPlace.ts), every message drawn by PearKit's own MessageRow with
 * `actions="under"` (Chat/USING.md), given what rKeyChat's rows carry through the row's slots (PearKit develop 6445f40):
 *  - `renderText`: names in the words as names (MentionTextContext, Mentions.tsx; gold for you), and bare addresses
 *    as links (a space link reads "pearcore link"; ../pending-pearkit/links.ts);
 *  - `below`: each space link (pearcore://…) as a block under the words, when the app says what it is (LinkBlocks);
 *  - `foldLines`: a long post folded at half the window, "Show more" / "Show less" (Guy, 2026-12-15).
 * It replaces the app's own row (RoomMessage), kept now only for the `messages` proposal.
 */
import React, { useCallback, useContext, useMemo } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { FeedList, LinkBlock, MentionTextContext, Text, findLinks, spaceLinks, type ChatMessage } from '../kit';
import { useDescribeLink } from '../pending-pearkit/LinkBlock';
import { SPACE_LINK_WORDS } from '../pending-pearkit/links';

type ListProps = React.ComponentProps<typeof FeedList>;

/** The words' line height in a row (MessageRow's, not compact). */
const LINE = 21;

export function RoomList(props: ListProps) {
  const { currentUserId, onLinkPress } = props;
  const mention = useContext(MentionTextContext);
  const describe = useDescribeLink();
  const { height } = useWindowDimensions();
  const foldLines = Math.max(8, Math.floor((height * 0.5) / LINE));

  // one run of plain words: its addresses as links, the rest through the names
  const renderText = useCallback(
    (t: string, m: ChatMessage): React.ReactNode | null => {
      if (m.system || m.redacted) return null;
      const mine = !!currentUserId && m.author.id === currentUserId;
      const named = (s: string, key?: number) => {
        const n = mention ? mention(s, mine) : null;
        return n == null ? s : key == null ? n : <React.Fragment key={key}>{n}</React.Fragment>;
      };
      const links = t.includes(':') || t.includes('www.') ? findLinks(t) : [];
      if (!links.length) return mention ? mention(t, mine) : null;
      const out: React.ReactNode[] = [];
      let at = 0;
      links.forEach((l, i) => {
        if (l.start > at) out.push(named(t.slice(at, l.start), i * 2));
        out.push(
          l.kind === 'space' ? (
            <React.Fragment key={i * 2 + 1}>{SPACE_LINK_WORDS}</React.Fragment>
          ) : (
            <Text key={i * 2 + 1} weight="medium" tone="primary-text" className="underline" accessibilityRole="link" onPress={() => onLinkPress?.(l.href)}>
              {t.slice(l.start, l.end)}
            </Text>
          ),
        );
        at = l.end;
      });
      if (at < t.length) out.push(named(t.slice(at), links.length * 2 + 2));
      return <>{out}</>;
    },
    [mention, currentUserId, onLinkPress],
  );

  // the space links of a message, each a block under its words
  const below = useMemo(
    () =>
      describe
        ? (m: ChatMessage) => {
            if (m.system || !m.text?.includes('://')) return null;
            const cards = spaceLinks(m.text)
              .map((href) => ({ href, card: describe(href, m) }))
              .filter((x) => x.card);
            if (!cards.length) return null;
            return (
              <View className="gap-1.5 pt-1.5">
                {cards.map(({ href, card }, i) => (
                  <LinkBlock key={href} card={card!} onPress={onLinkPress ? () => onLinkPress(href) : undefined} testID={`link-block-${m.id}-${i}`} />
                ))}
              </View>
            );
          }
        : undefined,
    [describe, onLinkPress],
  );

  return <FeedList actions="under" renderText={renderText} below={below} foldLines={foldLines} {...props} />;
}
