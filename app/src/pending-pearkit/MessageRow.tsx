/**
 * Staged here until rKeyChat moves to PearKit develop: PearKit's MessageRow (feat/chat-shell, unchanged but for its
 * actions) with the emoji-reaction tool of PearKit's branch feat/emoji-reactions. vite.config.ts puts this in place
 * of PearKit's own row where its MessageList imports it, so the props are the same.
 *
 * What changed, and why (the owner, 2026-12-09): "I'm not sure I want to see all of them right there when I click
 * on the comment. Somehow it's a little overbearing. I think I just like the new clean, thick and filled icon for
 * the little emoji plus. And then I hit it and it expands out to the most recent or most used ... I have to click on
 * the comment again to make it go away. I want to click out anywhere."
 * - A press on a message opens three icons under it: the emoji-plus, Reply, Copy. No emoji yet.
 * - The emoji-plus opens the pill (`quickReactions`, the person's most used, then the standard set) below it, with
 *   a plus at its end for the whole list (`onMore`).
 * - A press anywhere outside the message closes the icons; so does Escape, and so does picking.
 *
 * 2026-12-11, links (the owner: "if there's a link ... I want to be able to click on it, tap on it, and open it in
 * a browser", and a link to a space "should show up as ... a block"): an address pasted as it is becomes a link
 * (`linkify`, ./links.ts), and each space link in the words is drawn as a block under them (./LinkBlock.tsx) when
 * the app says what it is. A press on either goes to `onLinkPress` with the address.
 */
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { cn } from '../../../../pearkit--projects-shell/src/utils/cn';
import { copyToClipboard } from '../../../../pearkit--projects-shell/src/utils/clipboard';
import { Avatar } from '../../../../pearkit--projects-shell/src/components/Avatar/Avatar';
import { IconButton } from '../../../../pearkit--projects-shell/src/components/IconButton/IconButton';
import { Text } from '../../../../pearkit--projects-shell/src/components/Text/Text';
import { SelectionReply } from '../../../../pearkit--projects-shell/src/components/Chat/SelectionReply';
// the staged one: a file that is not on this device says "Not downloaded" (./Attachments.tsx)
import { Attachments } from './Attachments';
import { MarkdownText } from './MarkdownText';
import { messageTime } from '../../../../pearkit--projects-shell/src/components/Chat/chatLogic';
import { QUICK_REACTIONS, type ChatAttachment, type ChatAuthor, type ChatMessage } from '../../../../pearkit--projects-shell/src/components/Chat/types';
import { AgentMark } from './AgentMark';
import { ReactionAddButton, ReactionBox } from './EmojiReactions';
import type { ReactionAnchor } from './reactionsLogic';
import { LinkBlock, useDescribeLink } from './LinkBlock';
import { linkify, spaceLinks } from './links';
import { MentionTextContext } from './MentionText';
import { MessageExtrasContext, folds } from './MessageExtras';
import { useTheme } from '../../../../pearkit--projects-shell/src/theme/ThemeProvider';
// the `messages` proposal (Guy, 2026-12-16): five ways of putting the messages edge to edge (./messageLooks.ts)
import { useProposalOption } from '../proposals/registry';
import { MESSAGE_LIFT, authorColor, useMessageLooks } from './messageLooks';

export type ChatLook = 'bubbles' | 'flat';

export interface MessageRowProps {
  message: ChatMessage;
  /** Written by the person using the app: tinted with the primary, and on the right in `bubbles`. */
  mine?: boolean;
  /** Starts a group of messages from one author: shows the name and the avatar. Default true. */
  first?: boolean;
  /** Ends the group: gets the time and the pointed corner. Default true. */
  last?: boolean;
  /** The messages this one answers, to quote above the text. */
  quoted?: ChatMessage[];
  /** Bubbles (mine on the right), or flat rows like a document. Default `bubbles`. */
  look?: ChatLook;
  /** Tighter spacing and smaller type, for a sidebar. */
  compact?: boolean;
  /** The time under the last message of a group. Default true. */
  showTime?: boolean;
  /** Offered on the action strip and on the reaction pills. Without it there are no reactions to press. */
  onReact?: (id: string, emoji: string) => void;
  /** Offered on the action strip. */
  onReply?: (id: string) => void;
  /** A tile under the message was pressed. */
  onOpenAttachment?: (attachment: ChatAttachment, message: ChatMessage) => void;
  /**
   * Told after Copy, with the text and whether it reached the clipboard (a toast, say). The copy itself is always
   * `copyToClipboard`: an app with its own clipboard registers it once with `setClipboardWriter`.
   */
  onCopy?: (text: string, ok: boolean) => void;
  /** A link in the text was pressed. Without it the link opens with `Linking.openURL`. */
  onLinkPress?: (url: string) => void;
  /** The emoji on the action row, the person's most-used six as a rule. Default `QUICK_REACTIONS`. */
  quickReactions?: string[];
  /** The + on the action row: open the full emoji list for this message. */
  onMore?: (message: ChatMessage) => void;
  /** Words were selected inside the message and "Reply to this" pressed (web): answer quoting only those words. */
  onReplyToSelection?: (message: ChatMessage, text: string) => void;
  /** The author's avatar or name was pressed: open their profile (a bot's settings, a person's devices). */
  onAuthorPress?: (author: ChatAuthor) => void;
  className?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * One message: the author's avatar (or the agent's mark) and name on the first of a group, the text in a bubble
 * or a flat row, what it quotes, its attachments as tiles, its reactions as pills, and the time under the last of
 * a group. A press on the text opens a strip of quick reactions, Reply and Copy.
 */
export function MessageRow({
  message: m,
  mine,
  first = true,
  last = true,
  quoted = [],
  look = 'bubbles',
  compact,
  showTime = true,
  onReact,
  onReply,
  onOpenAttachment,
  onCopy,
  onLinkPress,
  quickReactions = QUICK_REACTIONS,
  onMore,
  onReplyToSelection,
  onAuthorPress,
  className,
  style,
}: MessageRowProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // the look of the `messages` proposal while it is open: 1 name line, 2 flat rows, 3 script, 4 tabs, 5 ribbons
  const L = useProposalOption('messages');
  useMessageLooks(L != null);
  const theme = useTheme();
  // the pill of emoji, open from the emoji-plus, and where that button is in the window
  const [pill, setPill] = useState(false);
  const [anchor, setAnchor] = useState<ReactionAnchor | null>(null);
  const addButton = useRef<React.ComponentRef<typeof View>>(null);
  const body = useRef<React.ComponentRef<typeof View>>(null);
  const web = Platform.OS === 'web';
  // the words with their bare addresses made links, and the space links among them, each drawn as a block below
  const words = useMemo(() => linkify(m.text ?? ''), [m.text]);
  const describe = useDescribeLink();
  // names drawn as names, when the app gives a way (MentionTextContext); otherwise the words as before
  const mention = useContext(MentionTextContext);
  // each run of plain words between the marks: a name in it becomes a button, the formatting around it stays
  const renderText = useMemo(() => (mention && !m.redacted && !m.system ? (t: string) => mention(t, !!mine) ?? t : undefined), [mention, m.redacted, m.system, mine]);
  const spaces = useMemo(() => (describe && !m.redacted && !m.system ? spaceLinks(m.text ?? '') : []), [describe, m.text, m.redacted, m.system]);
  // a delete on the strip, and the fold of a long message (MessageExtras.ts)
  const extras = useContext(MessageExtrasContext);
  const { height: windowHeight } = useWindowDimensions();
  const foldAt = extras.foldAt ?? Math.round(windowHeight * 0.5);
  const [height, setHeight] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const long = !m.redacted && folds(height, foldAt);
  const folded = long && !expanded;
  const deletable = !!extras.onDelete && !m.redacted && !m.pending && !!extras.canDelete?.(m, !!mine);
  // folded again: the top of the message comes back into sight, not the 17 000 px of page below it
  const fold = () => {
    setExpanded(false);
    if (web && typeof window !== 'undefined') {
      requestAnimationFrame(() => (body.current as unknown as HTMLElement | null)?.scrollIntoView?.({ block: 'start', behavior: 'auto' }));
    }
  };

  // The icons go away as soon as the person is doing something else: a press that ends anywhere outside this
  // message, or Escape. (While the pill is open it is the pill's own backdrop that takes the press.) The closing
  // waits for the press to be delivered, so what was pressed does not move from under the finger first.
  useEffect(() => {
    if (!open || pill || !web || typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onUp = (e: Event) => {
      const row = body.current as unknown as Node | null;
      if (row && e.target instanceof Node && row.contains(e.target)) return;
      timer = setTimeout(() => setOpen(false), 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, pill, web]);

  if (m.system) {
    return (
      <View className={cn('py-1.5', className)} style={style} accessibilityRole="text">
        <Text variant="micro" tone="subtle" className="text-center">
          {m.text}
        </Text>
      </View>
    );
  }

  const bubbles = look === 'bubbles';
  // in the proposal's looks, mine sit on the right in the name line, the tabs and the ribbons; the flat rows and the
  // script keep the words on the left and mark mine otherwise
  const right = !!mine && bubbles && (L == null || L === 1 || L === 4 || L === 5);
  const avatar = compact ? 22 : 28;
  const hasActions = !!onReact || !!onReply || !!onMore || !m.redacted || deletable;
  const reactions = (m.reactions ?? []).filter((r) => r.count > 0);
  const text = m.redacted && !m.text ? 'Message removed' : m.text;

  // ---- the proposal's looks (L): the line above a run, the bubble, the row around it ----
  const name = m.author.name;
  const nameTone = m.author.agent ? 'primary-text' : 'foreground';
  const time = showTime ? messageTime(m.ts) : null;
  const pressAuthor = onAuthorPress ? () => onAuthorPress(m.author) : undefined;
  const face = (size: number) => (m.author.agent ? <AgentMark size={size} /> : <Avatar seed={m.author.id} size={size} label={name.slice(0, 1)} accessibilityLabel={name} />);
  const who = (size: number, reverse = false) => (
    <Pressable onPress={pressAuthor} disabled={!pressAuthor} hitSlop={6} accessibilityRole={pressAuthor ? 'button' : undefined} accessibilityLabel={pressAuthor ? `Open ${name}'s profile` : name} className={cn('flex-row items-center gap-1.5', reverse && 'flex-row-reverse')}>
      {face(size)}
      <Text variant="caption" weight="bold" tone={nameTone as never}>
        {name}
      </Text>
      {time && L !== 1 ? (
        <Text variant="micro" tone="subtle">
          {time}
        </Text>
      ) : null}
    </Pressable>
  );
  const ribbon = authorColor(name, !!m.author.agent, theme.colors.primary);
  const lookHeader =
    L === 1 ? (
      // the picture and the name on one line above the run; mine need none, they are on the right
      !mine ? <View className="pb-1 pl-1">{who(20)}</View> : null
    ) : L === 2 ? (
      <View className={cn('pb-1', mine && 'self-end')}>{who(20, !!mine)}</View>
    ) : L === 3 ? (
      // a screenplay's cue: the name centred in small capitals over its lines
      <Pressable onPress={pressAuthor} disabled={!pressAuthor} accessibilityRole={pressAuthor ? 'button' : undefined} accessibilityLabel={pressAuthor ? `Open ${name}'s profile` : name} className="self-center pb-1">
        <Text variant="micro" weight="bold" tone={nameTone as never} className="rkc-msg-cue">
          {name}
          {time ? <Text variant="micro" tone="subtle">{`  ${time}`}</Text> : null}
        </Text>
      </Pressable>
    ) : L === 4 ? (
      // a folder tab standing up from the card's top edge, fused to it
      <View className={cn('px-2.5 pb-1 pt-1.5', mine ? 'self-end bg-primary/[0.22]' : 'self-start bg-overlay/[0.08]')} style={{ borderTopLeftRadius: 11, borderTopRightRadius: 11 }}>
        {who(18, !!mine)}
      </View>
    ) : (
      <Pressable onPress={pressAuthor} disabled={!pressAuthor} accessibilityRole={pressAuthor ? 'button' : undefined} accessibilityLabel={pressAuthor ? `Open ${name}'s profile` : name} className={cn('flex-row items-baseline gap-2 pb-0.5', mine && 'self-end')}>
        <Text variant="caption" weight="bold" style={{ color: ribbon }}>
          {name}
        </Text>
        {time ? <Text variant="micro" tone="subtle">{time}</Text> : null}
      </Pressable>
    );
  // the words' own box: a lifted bubble (1), nothing (2, 3, 5), a card under its tab (4)
  const lookBubble =
    L === 1
      ? cn('px-3 py-2 border', mine ? 'bg-primary/[0.28] border-primary/[0.25]' : 'bg-overlay/[0.07] border-overlay/[0.08]')
      : L === 4
        ? cn('self-stretch px-3 py-2', mine ? 'bg-primary/[0.22]' : 'bg-overlay/[0.08]')
        : L != null
          ? 'self-stretch py-0.5'
          : null;
  const lookBubbleStyle: ViewStyle | undefined =
    L === 1
      ? ({ borderRadius: 16, borderBottomRightRadius: right && last ? 5 : 16, borderBottomLeftRadius: !right && last ? 5 : 16, boxShadow: MESSAGE_LIFT } as ViewStyle)
      : L === 4
        ? ({
            borderRadius: 14,
            // the corner under the tab is square, so the tab and the card are one piece
            borderTopLeftRadius: first && !mine ? 0 : 14,
            borderTopRightRadius: first && mine ? 0 : 14,
            boxShadow: MESSAGE_LIFT,
          } as ViewStyle)
        : undefined;
  // the row: the list keeps 8 px at each side; theirs keep 8 more on the right (1), mine are set in from the left
  const lookRow: ViewStyle = {
    paddingTop: first ? (L === 4 ? 14 : L === 3 ? 14 : 10) : L === 4 ? 3 : 2,
    ...(L === 1 ? (mine ? { paddingLeft: '14%' } : { paddingRight: 8 }) : null),
    // yours: one shaded band for the whole run, its corners only at the run's two ends
    ...(L === 2
      ? mine
        ? { paddingHorizontal: 10, paddingBottom: last ? 8 : 0, marginTop: first ? 6 : 0, paddingTop: first ? 8 : 2, borderTopLeftRadius: first ? 12 : 0, borderTopRightRadius: first ? 12 : 0, borderBottomLeftRadius: last ? 12 : 0, borderBottomRightRadius: last ? 12 : 0 }
        : { paddingHorizontal: 2 }
      : null),
    ...(L === 3 ? (mine ? { paddingLeft: 44 } : { paddingRight: 8 }) : null),
    ...(L === 4 ? (mine ? { paddingLeft: '10%' } : { paddingRight: 4 }) : null),
    ...(L === 5
      ? mine
        ? { borderRightWidth: 3, borderColor: ribbon, paddingRight: 10, paddingLeft: '12%' }
        : { borderLeftWidth: 3, borderColor: ribbon, paddingLeft: 10, paddingRight: 8 }
      : null),
  } as ViewStyle;

  const copy = async () => {
    const ok = await copyToClipboard(m.text);
    onCopy?.(m.text, ok);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const content = (
    <View ref={body} className={cn(L != null ? 'min-w-0 flex-1' : bubbles ? 'max-w-[92%]' : 'min-w-0 flex-1', right ? 'items-end' : 'items-start')}>
      {onReplyToSelection && !m.redacted ? <SelectionReply containerRef={body} onReply={(text) => onReplyToSelection(m, text)} /> : null}
      {L != null && first ? (
        lookHeader
      ) : L == null && first && !right ? (
        <View className="flex-row items-baseline gap-2 pb-0.5">
          <Pressable onPress={onAuthorPress ? () => onAuthorPress(m.author) : undefined} disabled={!onAuthorPress} accessibilityRole={onAuthorPress ? 'button' : undefined} accessibilityLabel={onAuthorPress ? `${m.author.name}'s profile` : undefined}>
            <Text variant="caption" weight="semibold" tone={m.author.agent ? 'primary-text' : 'foreground'}>
              {m.author.name}
            </Text>
          </Pressable>
          {!bubbles && showTime ? (
            <Text variant="micro" tone="subtle">
              {messageTime(m.ts)}
            </Text>
          ) : null}
        </View>
      ) : null}

      {text || !m.attachments?.length ? (
      <Pressable
        onPress={hasActions ? () => setOpen((o) => !o) : undefined}
        accessibilityRole={hasActions ? 'button' : undefined}
        accessibilityLabel={hasActions ? `${m.author.name}: ${text}. Actions` : undefined}
        accessibilityState={{ expanded: open }}
        className={cn(
          // A word with no spaces (a pasted link, a hash) sets a flex item's minimum width, so without this cap the
          // bubble grows to the word and runs off the screen (2026-11-23: a pearcore:// link on a phone).
          'max-w-full',
          L == null && bubbles && (compact ? 'px-2.5 py-1.5' : 'px-3 py-[7px]'),
          // Like Messages: mine in the brand tint, everyone else on a quiet overlay; no edges.
          L == null && bubbles && (mine ? 'bg-primary/[0.28]' : 'bg-overlay/[0.06]'),
          lookBubble,
          web && hasActions && 'cursor-default',
        )}
        style={
          L != null
            ? lookBubbleStyle
            : bubbles
              ? { borderRadius: 17, borderBottomRightRadius: right && last ? 5 : 17, borderBottomLeftRadius: !right && last ? 5 : 17 }
              : undefined
        }
      >
        {quoted.map((q) => (
          <View key={q.id} className="mb-1 border-l-2 border-primary/60 pl-2">
            <Text variant="micro" weight="semibold" tone="primary-text">
              {q.author.name}
            </Text>
            <Text variant="micro" tone="muted" numberOfLines={2}>
              {q.redacted ? 'Message removed' : q.text}
            </Text>
          </View>
        ))}
        {m.redacted ? (
          <Text variant={compact ? 'body-sm' : 'body'} tone="subtle" selectable className="line-through" style={{ lineHeight: compact ? 18 : 19 }}>
            {text}
          </Text>
        ) : (
          // The words as Markdown: bold, code, lists, a fenced block, links. A pending row is lighter as a whole.
          // A long one is drawn only to half the window until "Show more" (its whole height is measured inside).
          <View style={folded ? { maxHeight: foldAt, overflow: 'hidden' } : undefined} testID={folded ? `message-folded-${m.id}` : undefined}>
            <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} className={L != null ? 'rkc-msg-big' : undefined}>
              <MarkdownText text={words} variant={compact ? 'body-sm' : 'body'} tone="foreground" selectable onLinkPress={onLinkPress} onCopyCode={onCopy} renderText={renderText} />
            </View>
          </View>
        )}
      </Pressable>
      ) : null}

      {long ? (
        // Show more under the folded message; open, a "Show less" that stays at the bottom of the screen for as
        // long as the message is in sight, so it folds again from anywhere in it (at the message's left edge: the
        // right corner holds the gold @ and the scroll button)
        <Pressable
          onPress={folded ? () => setExpanded(true) : fold}
          accessibilityRole="button"
          accessibilityLabel={folded ? 'Show more' : 'Show less'}
          testID={folded ? `message-more-${m.id}` : `message-less-${m.id}`}
          className={cn('mt-1 flex-row items-center gap-1 rounded-full border border-overlay/[0.10] bg-pane px-3 py-1', !folded ? 'self-start' : right ? 'self-end' : 'self-start', web && 'cursor-pointer')}
          style={!folded && web ? ({ position: 'sticky', bottom: 10, zIndex: 2 } as unknown as ViewStyle) : undefined}
        >
          <Text variant="caption" weight="semibold" tone="primary-text">
            {folded ? 'Show more' : 'Show less'}
          </Text>
        </Pressable>
      ) : null}

      {spaces.length && describe ? (
        <View className={cn('gap-1.5 pt-1.5', right ? 'items-end' : 'items-start')}>
          {spaces.map((href, i) => {
            const card = describe(href, m);
            return card ? <LinkBlock key={href} card={card} onPress={onLinkPress ? () => onLinkPress(href) : undefined} testID={`link-block-${m.id}-${i}`} /> : null;
          })}
        </View>
      ) : null}

      {m.attachments?.length ? (
        <View className="pt-1.5">
          <Attachments items={m.attachments} align={right ? 'right' : 'left'} onOpen={onOpenAttachment ? (a) => onOpenAttachment(a, m) : undefined} onActions={hasActions ? () => setOpen((o) => !o) : undefined} />
        </View>
      ) : null}

      {reactions.length ? (
        <View className={cn('flex-row flex-wrap gap-1 pt-1', right && 'justify-end')}>
          {reactions.map((r) => (
            <Pressable
              key={r.emoji}
              onPress={onReact ? () => onReact(m.id, r.emoji) : undefined}
              disabled={!onReact}
              accessibilityRole="button"
              accessibilityLabel={`${r.emoji} ${r.count}${r.mine ? ', yours' : ''}`}
              accessibilityState={{ selected: !!r.mine }}
              className={cn(
                'flex-row items-center gap-1 rounded-full border px-2 py-0.5',
                r.mine ? 'border-primary/60 bg-primary/[0.14]' : 'border-overlay/[0.10] bg-pane',
                web && onReact && 'cursor-pointer',
              )}
            >
              <Text style={{ fontSize: 12.5 }}>{r.emoji}</Text>
              <Text variant="micro" tone="muted">
                {r.count}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {open && hasActions ? (
        // Icons only, in one small pane: the emoji-plus, reply, copy. The emoji come only when the emoji-plus is pressed.
        <View className={cn('mt-1 flex-row', right && 'justify-end')} accessibilityRole="toolbar">
          <View className="flex-row items-center gap-0.5 rounded-full border border-overlay/[0.10] bg-pane px-1 py-0.5">
            {onReact ? (
              <ReactionAddButton
                size="sm"
                anchorRef={addButton}
                open={pill}
                onPress={() => {
                  if (pill) return setPill(false);
                  const show = (x: number, y: number, width: number, height: number) => {
                    setAnchor({ x, y, width, height });
                    setPill(true);
                  };
                  if (addButton.current?.measureInWindow) addButton.current.measureInWindow(show);
                  else setPill(true);
                }}
              />
            ) : null}
            {onReply ? <IconButton icon="reply" size="xs" tooltip="Reply" onPress={() => { onReply(m.id); setOpen(false); }} className="rounded-full" /> : null}
            {!m.redacted ? <IconButton icon={copied ? 'tick' : 'copy'} size="xs" tooltip={copied ? 'Copied' : 'Copy'} onPress={copy} className="rounded-full" /> : null}
            {deletable ? <IconButton icon={'trash-solid' as never} size="xs" tooltip="Delete" accessibilityLabel="Delete this message" testID={`message-delete-${m.id}`} onPress={() => { setOpen(false); extras.onDelete?.(m); }} className="rounded-full" /> : null}
          </View>
          {onReact ? (
            <ReactionBox
              open={pill}
              anchor={anchor}
              prefer="below"
              recent={quickReactions}
              // a pick, the plus, or a press anywhere else: the pill and the icons both go
              onClose={() => { setPill(false); setOpen(false); }}
              onPick={(e) => onReact(m.id, e)}
              onMore={onMore ? () => onMore(m) : undefined}
            />
          ) : null}
        </View>
      ) : null}

      {(bubbles && showTime && last && (L == null || L === 1)) || m.pending ? (
        <Text variant="micro" tone="subtle" className="px-1 pt-0.5">
          {[bubbles && showTime && (L == null || L === 1) ? messageTime(m.ts) : null, m.pending ? 'sending…' : null].filter(Boolean).join(' · ')}
        </Text>
      ) : null}
    </View>
  );

  if (L != null) {
    return (
      <View
        className={cn('flex-row', right ? 'justify-end' : 'justify-start', m.pending && 'opacity-60', L === 2 && mine && 'bg-primary/[0.10]', className)}
        style={[lookRow, style]}
      >
        {content}
      </View>
    );
  }

  return (
    <View
      className={cn('flex-row gap-2', right ? 'justify-end' : 'justify-start', m.pending && 'opacity-60', className)}
      // 2 px between the bubbles of a group, 10 px between groups (8 when compact).
      style={[{ paddingTop: first ? (compact ? 8 : 10) : 2 }, style]}
    >
      {!right ? (
        <View style={{ width: avatar }}>
          {first ? (
            // the picture opens the profile: a bot's settings, a person's devices
            <Pressable
              onPress={onAuthorPress ? () => onAuthorPress(m.author) : undefined}
              disabled={!onAuthorPress}
              hitSlop={6}
              accessibilityRole={onAuthorPress ? 'button' : undefined}
              accessibilityLabel={onAuthorPress ? `Open ${m.author.name}'s profile` : m.author.name}
            >
              {m.author.agent ? <AgentMark size={avatar} /> : <Avatar seed={m.author.id} size={avatar} label={m.author.name.slice(0, 1)} accessibilityLabel={m.author.name} />}
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {content}
    </View>
  );
}
