/**
 * One message of the calm conversation (calm.ts): its words, and on its bottom right edge the reactions it was given.
 * Nothing under it, no icons, no time: a hold on a phone, a plain click on a computer, opens it (CalmHeld.tsx). Drawn
 * through MessageList's `renderMessage`, so the list and its scrolling stay PearKit's.
 *
 * Staged for PearKit: the look is to become a way of PearKit's MessageRow (a row at rest with nothing under it), and
 * this file goes then. What PearKit's row gives a message is kept here: the names and links in the words, the block of
 * a space link under them, a long post folded, a reply to selected words on a computer.
 */
import React, { useCallback, useContext, useEffect, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import {
  AgentMark,
  Attachments,
  Avatar,
  LinkBlock,
  MarkdownText,
  MentionTextContext,
  MessageFold,
  SelectionReply,
  Text,
  findLinks,
  showReaction,
  spaceLinks,
  type ChatAttachment,
  type ChatMessage,
} from '../kit';
import { useDescribeLink } from './LinkBlock';
import { SPACE_LINK_WORDS } from './links';

/** One line of a message's words, as drawn here (PearKit's body text, a tenth larger). */
const LINE = 23;

/** How long a finger rests on a message before it opens. */
const HOLD_MS = 350;

/** The author's mark: the robot for an agent, the picture for a person. */
export function CalmMark({ name, agent, size }: { name: string; agent: boolean; size: number }) {
  return agent ? <AgentMark size={size} accessibilityLabel={`@${name}`} /> : <Avatar seed={name} size={size} label={name.slice(0, 1).toUpperCase()} />;
}

/** One run of plain words: names as names, bare addresses as links (as RoomList draws them). */
function useCalmText(mine: boolean, onLinkPress?: (url: string) => void) {
  const mention = useContext(MentionTextContext);
  return useCallback(
    (t: string): React.ReactNode | null => {
      const named = (s: string, key: number) => <React.Fragment key={key}>{(mention ? mention(s, mine) : null) ?? s}</React.Fragment>;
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
    [mention, mine, onLinkPress],
  );
}

export interface CalmBodyProps {
  m: ChatMessage;
  mine: boolean;
  quoted: ChatMessage[];
  /** Words that can be selected with the pointer (a computer); on a phone the hold belongs to the message. */
  selectable: boolean;
  /** A long post shows its first lines and "Show more" (in the conversation; held and on its page it is whole). */
  fold?: boolean;
  onLinkPress?: (url: string) => void;
  onOpenAttachment?: (a: ChatAttachment) => void;
}

/** What a message holds: what it answers, its words, its links and files. The same in the conversation and when held. */
export function CalmBody({ m, mine, quoted, selectable, fold, onLinkPress, onOpenAttachment }: CalmBodyProps) {
  const renderText = useCalmText(mine, onLinkPress);
  const describe = useDescribeLink();
  const { height } = useWindowDimensions();
  if (m.redacted) return <span className="rkc-calm-t is-subtle">Message removed</span>;
  const words = m.text ? (
    <div className="rkc-calm-words">
      <MarkdownText text={m.text} onLinkPress={onLinkPress} softBreaks selectable={selectable} renderText={renderText} />
    </div>
  ) : null;
  // the space links of the message, each a block under its words (as RoomList's `below`)
  const cards =
    describe && m.text?.includes('://')
      ? spaceLinks(m.text)
          .map((href) => ({ href, card: describe(href, m) }))
          .filter((x) => x.card)
      : [];
  return (
    <>
      {quoted.map((q) => (
        <div key={q.id} className="rkc-calm-quote">
          <span className="rkc-calm-t is-small is-muted is-one">
            {q.author.name}: {q.text}
          </span>
        </div>
      ))}
      {words && fold ? (
        <MessageFold lines={Math.max(8, Math.floor((height * 0.5) / LINE))} lineHeight={LINE}>
          {words}
        </MessageFold>
      ) : (
        words
      )}
      {cards.length ? (
        <div className="rkc-calm-below" data-calm-skip="">
          {cards.map(({ href, card }, i) => (
            <LinkBlock key={href} card={card!} onPress={onLinkPress ? () => onLinkPress(href) : undefined} testID={`link-block-${m.id}-${i}`} />
          ))}
        </div>
      ) : null}
      {m.attachments?.length ? (
        <div data-calm-skip="" style={{ marginTop: m.text ? 8 : 0 }}>
          <Attachments items={m.attachments} align={mine ? 'right' : 'left'} onOpen={onOpenAttachment ? (a) => onOpenAttachment(a) : undefined} />
        </div>
      ) : null}
    </>
  );
}

/**
 * The reactions a message was given, resting on its bottom right edge: a press gives mine, or takes it back.
 */
export function CalmChips({ m, away, onReact }: { m: ChatMessage; away?: boolean; onReact?: (emoji: string) => void }) {
  if (!m.reactions?.length || m.redacted) return null;
  return (
    <div className={`rkc-calm-chips${away ? ' is-away' : ''}`} data-testid={`calm-chips-${m.id}`}>
      {m.reactions.map((r) => (
        <button key={r.emoji} type="button" className={`rkc-calm-chip${r.mine ? ' is-mine' : ''}`} aria-label={`${r.count} reacted`} disabled={!onReact} onClick={() => onReact?.(r.emoji)}>
          <span>{showReaction(r.emoji)}</span>
          {r.count > 1 ? <span className="rkc-calm-t is-small is-semi">{r.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Part of the message that has its own press: a link, a file. */
const hasOwnPress = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('[data-calm-skip],a,[role="link"],[role="button"]:not(.rkc-calm-bubble)');

/**
 * Open a message: a hold on a touch screen (the finger rests, does not slide), a plain click with a pointer (Guy,
 * 2026-12-19), Enter from the keyboard. `onOpen` is told where the message is on the screen.
 */
export function useHold(touch: boolean, onOpen: (rect: DOMRect) => void) {
  const timer = useRef<number | null>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  // the finger slid (a scroll), not the page under it (the keyboard going down moves every message)
  useEffect(() => () => stop.current?.(), []);
  const slid = (e: React.PointerEvent) => !!from.current && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 10;
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (!touch || hasOwnPress(e.target)) return;
      stop.current?.();
      const el = e.currentTarget;
      from.current = { x: e.clientX, y: e.clientY };
      el.classList.add('is-pressing');
      const end = () => {
        if (timer.current != null) window.clearTimeout(timer.current);
        timer.current = null;
        stop.current = null;
        el.classList.remove('is-pressing');
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', end, true);
      };
      stop.current = end;
      // the finger lifts, or the page takes the touch for a scroll: wherever that happens
      window.addEventListener('pointerup', end, true);
      window.addEventListener('pointercancel', end, true);
      timer.current = window.setTimeout(() => {
        end();
        navigator.vibrate?.(8);
        onOpen(el.getBoundingClientRect());
      }, HOLD_MS);
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (slid(e)) stop.current?.();
    },
    onPointerLeave: (e: React.PointerEvent<HTMLDivElement>) => {
      if (slid(e)) stop.current?.();
    },
    onContextMenu: (e: React.MouseEvent<HTMLDivElement>) => {
      if (touch) e.preventDefault();
    },
    onClick: (e: React.MouseEvent<HTMLDivElement>) => {
      if (touch || hasOwnPress(e.target) || window.getSelection()?.toString()) return;
      onOpen(e.currentTarget.getBoundingClientRect());
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onOpen(e.currentTarget.getBoundingClientRect());
    },
  };
}

export interface CalmRowProps extends Omit<CalmBodyProps, 'selectable' | 'fold'> {
  /** The first message of a run by one author: where the name goes. */
  first: boolean;
  touch: boolean;
  /** This message is held, and drawn by the held view for now. */
  away?: boolean;
  onHold: (rect: DOMRect) => void;
  /** Give or take back a reaction (absent: the reactions only show). */
  onReact?: (emoji: string) => void;
  onAuthorPress?: (name: string) => void;
  /** A computer: "Reply to this" over selected words. */
  onReplyToSelection?: (text: string) => void;
}

export function CalmRow({ m, mine, quoted, first, touch, away, onHold, onReact, onAuthorPress, onReplyToSelection, onLinkPress, onOpenAttachment }: CalmRowProps) {
  const hold = useHold(touch, onHold);
  const bubble = useRef<HTMLDivElement>(null);
  const agent = !!m.author.agent;
  return (
    <div className={`rkc-calm-row ${mine ? 'is-mine' : 'is-theirs'}${first ? ' is-first' : ''}`} style={{ opacity: m.pending ? 0.6 : undefined }} data-testid={`calm-row-${m.id}`}>
      {/* who it is by, over the first of an answer's messages; my own need no name */}
      {first && !mine ? (
        <button type="button" className="rkc-calm-who" aria-label={`@${m.author.name}`} data-testid={`calm-who-${m.id}`} onClick={() => onAuthorPress?.(m.author.name)}>
          <CalmMark name={m.author.name} agent={agent} size={20} />
          <span className="rkc-calm-t is-name">{m.author.name}</span>
        </button>
      ) : null}
      <div className="rkc-calm-msg">
        <div
          ref={bubble}
          className={`rkc-calm-bubble${mine ? ' is-mine' : ''}${away ? ' is-away' : ''}`}
          role="button"
          tabIndex={0}
          aria-label={`Message from ${mine ? 'you' : m.author.name}`}
          data-testid={`calm-message-${m.id}`}
          {...hold}
        >
          <CalmBody m={m} mine={mine} quoted={quoted} selectable={!touch} fold onLinkPress={onLinkPress} onOpenAttachment={onOpenAttachment} />
          {!touch && onReplyToSelection && !m.redacted ? <SelectionReply containerRef={bubble as never} onReply={onReplyToSelection} /> : null}
        </div>
        <CalmChips m={m} away={away} onReact={onReact} />
      </div>
    </div>
  );
}
