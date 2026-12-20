/**
 * One message of the proposal `calm` (calm.ts): its words, and nothing under them. No icons, no time: a hold on a
 * phone, a plain click on a computer, opens it (CalmFocus.tsx). Drawn through MessageList's `renderMessage`, so the
 * list and its scrolling stay PearKit's.
 *
 * A sketch for the proposal: once one option is picked the look goes to PearKit's MessageRow and this file goes. The
 * block of a space link under a message (RoomList's `below`) is not drawn here.
 */
import React, { useCallback, useContext, useEffect, useRef } from 'react';
import { AgentMark, Attachments, Avatar, MarkdownText, MentionTextContext, Text, findLinks, showReaction, useTheme, type ChatAttachment, type ChatMessage } from '../kit';
import { SPACE_LINK_WORDS } from '../pending-pearkit/links';
import { calmShowsReactions } from './calm';
import { colorOf } from './WideRow';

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
  onLinkPress?: (url: string) => void;
  onOpenAttachment?: (a: ChatAttachment) => void;
}

/** What a message holds: what it answers, its words, its files. The same in the conversation and when held. */
export function CalmBody({ m, mine, quoted, selectable, onLinkPress, onOpenAttachment }: CalmBodyProps) {
  const renderText = useCalmText(mine, onLinkPress);
  if (m.redacted) return <span className="rkc-calm-t is-subtle">Message removed</span>;
  return (
    <>
      {quoted.map((q) => (
        <div key={q.id} className="rkc-calm-quote">
          <span className="rkc-calm-t is-small is-muted is-one">
            {q.author.name}: {q.text}
          </span>
        </div>
      ))}
      {m.text ? (
        <div className="rkc-calm-words">
          <MarkdownText text={m.text} onLinkPress={onLinkPress} softBreaks selectable={selectable} renderText={renderText} />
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

export interface CalmRowProps extends Omit<CalmBodyProps, 'selectable'> {
  /** The first message of a run by one author: where the name goes. */
  first: boolean;
  option: number;
  /** More than two people and agents talk here: option 2 names its answers only then. */
  crowd: boolean;
  touch: boolean;
  /** Option 5: this message is the open one. */
  open?: boolean;
  /** Options 1-4: this message is held, and drawn by the held view for now. */
  away?: boolean;
  /** Option 5, open: what stands under the words (CalmInline). */
  panel?: React.ReactNode;
  onHold: (rect: DOMRect) => void;
  onReact?: (emoji: string) => void;
}

export function CalmRow({ m, mine, quoted, first, option, crowd, touch, open, away, panel, onHold, onReact, onLinkPress, onOpenAttachment }: CalmRowProps) {
  const primary = useTheme().colors.primary;
  const hold = useHold(touch, onHold);
  const agent = !!m.author.agent;
  // who it is by: over an answer (option 2: only in a crowd), and over every run where all the messages share one edge
  const named = first && (option === 5 || (!mine && (option !== 2 || crowd)));
  const rule = mine ? '#ffffff' : colorOf(m.author.name, agent, primary);
  const chips = calmShowsReactions(option) && !open ? (m.reactions ?? []) : [];
  return (
    <div
      className={`rkc-calm-row ${mine ? 'is-mine' : 'is-theirs'}${first ? ' is-first' : ''}${open ? ' is-open' : ''}`}
      style={{ opacity: m.pending ? 0.6 : undefined, ['--calm-rule' as never]: rule }}
      data-testid={`calm-row-${m.id}`}
    >
      {named ? (
        <div className="rkc-calm-who">
          <CalmMark name={m.author.name} agent={agent} size={20} />
          <span className="rkc-calm-t is-name" style={{ color: option === 5 ? rule : undefined }}>
            {mine ? 'You' : m.author.name}
          </span>
        </div>
      ) : null}
      <div
        className={`rkc-calm-bubble${mine ? ' is-mine' : ''}${away ? ' is-away' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`Message from ${mine ? 'you' : m.author.name}`}
        data-testid={`calm-message-${m.id}`}
        {...hold}
      >
        <CalmBody m={m} mine={mine} quoted={quoted} selectable={!touch} onLinkPress={onLinkPress} onOpenAttachment={onOpenAttachment} />
      </div>
      {chips.length ? (
        <div className="rkc-calm-chips">
          {chips.map((r) => (
            <button key={r.emoji} type="button" className={`rkc-calm-chip${r.mine ? ' is-mine' : ''}`} aria-label={`${r.count} reacted`} onClick={() => onReact?.(r.emoji)}>
              <span>{showReaction(r.emoji)}</span>
              {r.count > 1 ? <span className="rkc-calm-t is-small is-semi">{r.count}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {panel}
    </div>
  );
}
