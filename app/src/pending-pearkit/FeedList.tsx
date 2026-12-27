/**
 * PearKit's MessageList with one rule for where the conversation stands (feedPlace.ts), in place of the list's four
 * separate numbers (Guy, 2026-12-24: "the chat shoots way up the message history when I go in and out of the text
 * field ... we need one universal function").
 *
 * What is different from PearKit's list, and nothing else:
 *  - the place is one number, kept by `settle`, the only thing that moves the list besides the person's own scroll;
 *  - in a browser the list measures itself (a ResizeObserver and its own scroll listener on the scroll node), so a
 *    change is answered in the frame it happens in; react-native-web's `onLayout` comes a moment later, after the
 *    browser has already moved a list that grew, and the old list then moved it a second time;
 *  - `inset`: how much of the bottom something lying over the list covers (the writing field). The list leaves that
 *    room after its last line, and when it changes the conversation moves with it.
 * Staged until PearKit's own list has the rule; then this file goes and RoomList takes PearKit's again.
 */
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  HeldMessage,
  MessageRow,
  REACH_TOP_PX,
  Text,
  cn,
  copyToClipboard,
  dayLabel,
  deleteKinds,
  placeOf,
  quotedMessages,
  useTheme,
  type ChatAttachment,
  type ChatAuthor,
  type ChatLook,
  type ChatMessage,
  type ChatRef,
  type HeldRect,
  type MessageRowProps,
} from 'pearkit';
import { feedFromEnd, feedGrowth, feedTop, settleFeed, type FeedSizes, type FeedWhy } from './feedPlace';

/** What the list passes on to each row as it is ("reply to anything": the actions under, options, made things). */
export type FeedListRowProps = Pick<
  MessageRowProps,
  | 'actions'
  | 'recentReactions'
  | 'onChoose'
  | 'madeMenu'
  | 'onReactMade'
  | 'onReplyMade'
  | 'heldMade'
  | 'onApprove'
  | 'canApprove'
  | 'onDelete'
  | 'canDelete'
  | 'renderText'
  | 'below'
  | 'foldLines'
  | 'avatars'
  | 'textScale'
  | 'onDeleteForMe'
  | 'onDeleteForEveryone'
>;

export interface FeedListProps extends FeedListRowProps {
  /** The room's owner (their id): they may delete any message for everyone. */
  roomOwnerId?: string;
  messages: ChatMessage[];
  /** Whose messages are "mine": tinted, and on the right in `bubbles`. */
  currentUserId?: string;
  onReact?: (id: string, emoji: string) => void;
  onReply?: (id: string) => void;
  onOpenAttachment?: (attachment: ChatAttachment, message: ChatMessage) => void;
  /** Draw a message yourself (a card for an agent's ask, say); return null or undefined and `MessageRow` draws it as usual. */
  renderMessage?: (message: ChatMessage) => ReactNode;
  /** Shown while there are no messages, filling the pane. */
  emptyState?: ReactNode;
  /** Bubbles (mine on the right), or flat rows like a document. Default `bubbles`. */
  look?: ChatLook;
  /** Tighter spacing and smaller type, for a sidebar. */
  compact?: boolean;
  /** A line between days. Default true. */
  showDays?: boolean;
  /** The time under the last message of a group. Default true. */
  showTimes?: boolean;
  /** Told after a message's text was copied, with the text and whether it reached the clipboard. See `setClipboardWriter`. */
  onCopy?: (text: string, ok: boolean) => void;
  /** A link in a message was pressed. Without it the link opens with `Linking.openURL`. */
  onLinkPress?: (url: string) => void;
  /** The emoji on each message's action row, the person's most-used six as a rule. Default `QUICK_REACTIONS`. */
  quickReactions?: string[];
  /** The + on a message's action row: open the full emoji list for it. */
  onMore?: (message: ChatMessage) => void;
  /** Words were selected inside a message and "Reply to this" pressed (web): answer quoting only those words. */
  onReplyToSelection?: (message: ChatMessage, text: string) => void;
  /** An author's avatar or name was pressed: open their profile. */
  onAuthorPress?: (author: ChatAuthor) => void;
  /** A double click on a message's reference: go back to the thing. */
  onOpenRef?: (ref: ChatRef) => void;
  /** Above the first message, inside the scroll (the start of the conversation, a "load more" button). */
  header?: ReactNode;
  /**
   * The person scrolled within 80 px of the top: fetch older messages. Called once; it is called again only after
   * the content has grown, so a page put in front does not ask for the next one by itself.
   */
  onReachTop?: () => void;
  /** Older messages are on their way: a spinner line above the first message. */
  loadingOlder?: boolean;
  /** Under the messages, inside the scroll (a typing line, say). */
  footer?: ReactNode;
  /**
   * How much of the bottom of the list something lying over it covers, in px (a writing field): the list ends with
   * that much empty room, and when it changes, what sat against the field still sits against it.
   */
  inset?: number;
  /**
   * How much of the top of the list something lying over it covers, in px (a title bar that floats): the list starts
   * with that much empty room, so the first message can be read and the others run on behind the bar.
   */
  topRoom?: number;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * The messages of a conversation, newest at the bottom. Messages from one author within five minutes share one
 * name and avatar; a line marks each new day. It stays at the newest message as new ones arrive, unless the
 * person scrolled up to read; and when older messages are put in front, the view stays where it was. Where it stands
 * is kept through every change of its window (feedPlace.ts).
 */
export function FeedList({
  messages,
  currentUserId,
  onReact,
  onReply,
  onOpenAttachment,
  renderMessage,
  emptyState,
  look = 'bubbles',
  compact,
  showDays = true,
  showTimes = true,
  onCopy,
  onLinkPress,
  quickReactions,
  onMore,
  onReplyToSelection,
  onAuthorPress,
  onOpenRef,
  header,
  onReachTop,
  loadingOlder,
  footer,
  inset = 0,
  topRoom = 0,
  className,
  style,
  roomOwnerId,
  ...rowProps
}: FeedListProps) {
  const theme = useTheme();
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  /** Where the conversation stands: how far the bottom edge of what is seen is from its end (feedPlace.ts). */
  const fromEnd = useRef(0);
  /** What the list measured the last time it settled; null while it is not on the page. */
  const seen = useRef<FeedSizes | null>(null);
  /** The offset the list put itself at, so its own move is not taken for the person's scroll. */
  const placed = useRef<number | null>(null);
  /** The room left for `inset`, measured where it is drawn. */
  const room = useRef<React.ComponentRef<typeof View>>(null);
  /** Outside a browser the list hears of itself through its events. */
  const told = useRef({ box: 0, content: 0, top: 0, inset: 0 });
  const insetRef = useRef(inset);
  insetRef.current = inset;
  const reachedTop = useRef(false);
  const onReachTopRef = useRef(onReachTop);
  onReachTopRef.current = onReachTop;
  const firstId = useRef(messages[0]?.id);
  const lastId = useRef(messages[messages.length - 1]?.id);
  const wasLoading = useRef(!!loadingOlder);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // `actions="hold"`: the message that was held, by its id, so it stays the live one (a reaction arriving shows)
  const [held, setHeld] = useState<{ id: string; rect: HeldRect } | null>(null);
  const holds = rowProps.actions === 'hold';

  /** The scroll node, in a browser. */
  const node = useCallback((): HTMLElement | null => {
    if (typeof document === 'undefined' || typeof ResizeObserver === 'undefined') return null;
    const n = (scroller.current as unknown as { getScrollableNode?: () => unknown } | null)?.getScrollableNode?.();
    return n && typeof (n as HTMLElement).scrollTop === 'number' ? (n as HTMLElement) : null;
  }, []);

  /** The list as it is now; null while it is not on the page (nothing to measure). */
  const measure = useCallback((): (FeedSizes & { top: number }) | null => {
    const el = node();
    if (el) {
      if (!el.clientHeight) return null;
      const r = room.current as unknown as HTMLElement | null;
      return { box: el.clientHeight, content: el.scrollHeight, inset: r?.offsetHeight ?? 0, top: el.scrollTop };
    }
    const t = told.current;
    return t.box && t.content ? { box: t.box, content: t.content, inset: t.inset, top: t.top } : null;
  }, [node]);

  /**
   * The one function that moves the list. Asked after every change of size, whatever changed: it works out the place
   * (settleFeed) and puts the list there. `line`: the change is the loading line, which is no reason to ask for
   * older messages again.
   */
  const settle = useCallback(
    (why?: FeedWhy & { line?: boolean }) => {
      const now = measure();
      if (!now) {
        seen.current = null;
        return;
      }
      const was = seen.current;
      if (was && !why?.line && feedGrowth(was, now) > 0) reachedTop.current = false;
      fromEnd.current = settleFeed(fromEnd.current, was, now, why);
      seen.current = { box: now.box, content: now.content, inset: now.inset };
      const top = feedTop(fromEnd.current, now);
      placed.current = top;
      if (Math.abs(now.top - top) < 1) return;
      const el = node();
      if (el) el.scrollTop = top;
      else {
        told.current.top = top;
        scroller.current?.scrollTo({ y: top, animated: false });
      }
    },
    [measure, node],
  );

  /** The person scrolled: that is the new place. The list's own moves, and a scroll a change of size caused, are not. */
  const scrolled = useCallback(() => {
    const now = measure();
    const was = seen.current;
    if (!now || !was) return;
    // the window or the conversation changed size and `settle` has not been asked yet: it will put the list back
    if (now.box !== was.box || now.content !== was.content) return;
    if (placed.current != null && Math.abs(now.top - placed.current) < 1) return;
    placed.current = null;
    fromEnd.current = feedFromEnd(now.top, now);
    if (onReachTopRef.current && now.top <= REACH_TOP_PX && !reachedTop.current) {
      reachedTop.current = true;
      onReachTopRef.current();
    }
  }, [measure]);

  // In a browser the list watches itself: its window, what scrolls in it, and the person's scroll.
  const listed = messages.length > 0 || !emptyState;
  useLayoutEffect(() => {
    const el = node();
    if (!el) return;
    const watch = new ResizeObserver(() => settle());
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    el.addEventListener('scroll', scrolled, { passive: true });
    settle();
    return () => {
      watch.disconnect();
      el.removeEventListener('scroll', scrolled);
      seen.current = null;
    };
  }, [listed, node, settle, scrolled]);

  // The messages changed: say why before the page is drawn, so the list is never seen in the wrong place.
  const last = messages[messages.length - 1];
  const lastMine = !!last && !!currentUserId && last.author.id === currentUserId;
  useLayoutEffect(() => {
    const first = messages[0]?.id;
    const wasFirst = firstId.current;
    // older messages put in front: the first message changed, and the old first one is still in the list
    const older = first !== wasFirst && wasFirst !== undefined && messages.some((m) => m.id === wasFirst);
    firstId.current = first;
    const newLast = last?.id !== lastId.current;
    lastId.current = last?.id;
    const loading = !!loadingOlder;
    const line = loading !== wasLoading.current;
    wasLoading.current = loading;
    // the loading line coming or going must not move what the person reads, unless they are at the very top, where
    // they should see it
    const atTop = (measure()?.top ?? 0) <= 0;
    if (older || (line && !atTop)) settle({ above: true, line: line && !older });
    else if (newLast && lastMine) settle({ toEnd: true }); // my own always show
    else settle({ line });
  }, [messages, last?.id, lastMine, loadingOlder, inset, measure, settle]);

  if (!messages.length && emptyState) {
    return (
      <View className={cn('flex-1 items-center justify-center p-6', className)} style={style}>
        {emptyState}
      </View>
    );
  }

  const web = typeof document !== 'undefined' && typeof ResizeObserver !== 'undefined';
  // the list's margin: thin, so the words reach near the edges of a phone (2026-11-23, "fit more")
  const pad = compact ? 6 : 8;
  const heldMessage = held ? byId.get(held.id) : undefined;
  const heldMine = !!heldMessage && !!currentUserId && heldMessage.author.id === currentUserId;
  const heldKinds = heldMessage ? deleteKinds(heldMessage, { me: currentUserId, roomOwnerId }) : null;
  return (
    <>
      <ScrollView
        ref={scroller}
        className={cn('flex-1', className)}
        style={style}
        contentContainerStyle={{ padding: pad, paddingBottom: 4, flexGrow: 1, justifyContent: 'flex-end' }}
        accessibilityLabel="Messages"
        scrollEventThrottle={16}
        {...(web
          ? null
          : {
              // outside a browser the list hears of itself here, and the same one function answers
              onLayout: (ev: { nativeEvent: { layout: { height: number } } }) => {
                told.current.box = ev.nativeEvent.layout.height;
                settle();
              },
              onScroll: (ev: { nativeEvent: { contentOffset: { y: number } } }) => {
                told.current.top = ev.nativeEvent.contentOffset.y;
                scrolled();
              },
              onContentSizeChange: (_w: number, h: number) => {
                told.current.content = h;
                told.current.inset = insetRef.current; // the room is in this height
                settle();
              },
            })}
        keyboardShouldPersistTaps="handled"
      >
        {topRoom ? <View style={{ height: topRoom, flexShrink: 0 }} /> : null}
        {loadingOlder ? (
          <View
            className="flex-row items-center justify-center gap-2 py-2"
            accessibilityLiveRegion="polite"
            accessibilityLabel="Loading older messages"
          >
            <ActivityIndicator size="small" color={theme.colors.muted} />
            <Text variant="micro" tone="muted">
              Loading older messages…
            </Text>
          </View>
        ) : null}
        {header}
        {messages.map((m, i) => {
          const { first, last: lastOfGroup, newDay } = placeOf(messages, i);
          const custom = renderMessage?.(m); // null or undefined: the app leaves this one to MessageRow
          return (
            <React.Fragment key={m.id}>
              {showDays && newDay ? (
                <View className="flex-row items-center gap-3 py-2" accessibilityRole="text">
                  <View className="h-px flex-1 bg-overlay/[0.08]" />
                  <Text variant="micro" tone="subtle">
                    {dayLabel(m.ts)}
                  </Text>
                  <View className="h-px flex-1 bg-overlay/[0.08]" />
                </View>
              ) : null}
              {custom != null ? (
                custom
              ) : (
                <MessageRow
                  message={m}
                  mine={!!currentUserId && m.author.id === currentUserId}
                  deleteWho={{ me: currentUserId, roomOwnerId }}
                  first={first}
                  last={lastOfGroup}
                  quoted={quotedMessages(m, byId)}
                  look={look}
                  compact={compact}
                  showTime={showTimes}
                  onReact={onReact}
                  onReply={onReply}
                  onOpenAttachment={onOpenAttachment}
                  onCopy={onCopy}
                  onLinkPress={onLinkPress}
                  quickReactions={quickReactions}
                  onMore={onMore}
                  onReplyToSelection={onReplyToSelection}
                  onAuthorPress={onAuthorPress}
                  onOpenRef={onOpenRef}
                  {...rowProps}
                  onHold={holds ? (message, rect) => setHeld({ id: message.id, rect }) : undefined}
                  held={held?.id === m.id}
                />
              )}
            </React.Fragment>
          );
        })}
        {footer}
        {/* the room for what lies over the bottom of the list */}
        <View ref={room} style={{ height: inset, flexShrink: 0 }} />
      </ScrollView>
      {held && heldMessage && heldKinds ? (
        <HeldMessage
          message={heldMessage}
          mine={heldMine}
          rect={held.rect}
          quoted={quotedMessages(heldMessage, byId)}
          favourites={rowProps.recentReactions}
          can={{
            react: !!onReact,
            reply: !!onReply,
            deleteOne:
              !!rowProps.onDelete && (rowProps.canDelete ? rowProps.canDelete(heldMessage, heldMine) : heldMine),
            forMe: !!rowProps.onDeleteForMe && heldKinds.forMe,
            forEveryone: !!rowProps.onDeleteForEveryone && heldKinds.forEveryone,
          }}
          row={{ look, compact, onOpenAttachment, onCopy, onLinkPress, onOpenRef, ...rowProps }}
          onClose={() => setHeld(null)}
          onReact={(c) => onReact?.(heldMessage.id, c)}
          onReply={() => onReply?.(heldMessage.id)}
          onCopy={() => void copyToClipboard(heldMessage.text).then((ok) => onCopy?.(heldMessage.text, ok))}
          onDelete={() => rowProps.onDelete?.(heldMessage.id)}
          onDeleteForMe={() => rowProps.onDeleteForMe?.(heldMessage.id)}
          onDeleteForEveryone={() => rowProps.onDeleteForEveryone?.(heldMessage.id)}
        />
      ) : null}
    </>
  );
}
