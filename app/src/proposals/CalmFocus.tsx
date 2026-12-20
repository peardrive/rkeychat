/**
 * A held message of the proposal `calm` (calm.ts): the message, and what can be done with it. Guy, 2026-12-19: "if
 * you're trying to get the options menu for a comment, you see the comment and the options menu, that's basically it.
 * You have your back control ... you just see what you need when you need it".
 *
 * In every option, in this order: who wrote it and when (and how long an agent worked), the reactions it was given,
 * the emoji, then at most four words to press: Reply, Copy, Details, Delete. Details is there on an agent's answer
 * that took steps, and shows them set apart from the answer, as code is from prose. Delete asks which kind.
 *  1 Guy's words: the page blurs, the message comes to the centre, the emoji in two rows, a glass list.
 *  2 Grok: the message stays where it is, a small menu at its side; Details is a sheet.
 *  3 The card: the message rises as a card, round buttons under it; Details turns the card over.
 *  4 The drawer: the message ringed in place, a drawer of big tiles from the bottom (from the side on a wide window).
 *  5 In line: no pop-up; the message opens where it is (CalmInline).
 * Options 1-4 are a pop-up, so they go through PearKit's AppModal. The emoji are PearKit's own lists and this
 * device's favourites; none is written here.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppModal as Modal, EMOJI_CATEGORIES, Icon, isHeart, pillReactions, showReaction, type ChatAttachment, type ChatMessage } from '../kit';
import { stepParts, tookWords, whenWords, type CalmStep } from './calm';
import { CalmBody, CalmMark } from './CalmRow';

export interface CalmFocusProps {
  option: number;
  m: ChatMessage;
  mine: boolean;
  /** Where the message is in the conversation, on the screen. */
  rect: DOMRect;
  quoted: ChatMessage[];
  /** What the agent did before this answer (none: no Details). */
  steps: CalmStep[];
  /** The emoji this device uses most. */
  favourites: string[];
  touch: boolean;
  can: { react: boolean; reply: boolean; forMe: boolean; forEveryone: boolean };
  onClose: () => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onCopy: () => void;
  onDeleteForMe: () => void;
  onDeleteForEveryone: () => void;
  onLinkPress?: (url: string) => void;
  onOpenAttachment?: (a: ChatAttachment) => void;
}

type Act = { key: string; icon: string; label: string; danger?: boolean; onPress: () => void };

/** What the open message is doing: more emoji shown, the two kinds of delete asked, the steps shown. */
function useHeld(p: CalmFocusProps) {
  const [more, setMore] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [details, setDetails] = useState(false);
  const then = (what: () => void) => () => {
    what();
    p.onClose();
  };
  const acts: Act[] = deleting
    ? [
        { key: 'for-me', icon: 'trash-solid', label: 'For me', danger: true, onPress: then(p.onDeleteForMe) },
        ...(p.can.forEveryone && !p.m.redacted ? [{ key: 'for-everyone', icon: 'users-solid', label: 'For everyone', danger: true, onPress: then(p.onDeleteForEveryone) }] : []),
        { key: 'keep', icon: 'chevron-left', label: 'Keep', onPress: () => setDeleting(false) },
      ]
    : [
        ...(p.can.reply && !p.m.redacted ? [{ key: 'reply', icon: 'reply', label: 'Reply', onPress: then(p.onReply) }] : []),
        ...(p.m.text && !p.m.redacted ? [{ key: 'copy', icon: 'copy', label: 'Copy', onPress: then(p.onCopy) }] : []),
        ...(p.steps.length ? [{ key: 'details', icon: 'list-solid', label: details ? (p.option === 3 ? 'Answer' : 'Hide details') : 'Details', onPress: () => setDetails((d) => !d) }] : []),
        ...(p.can.forMe ? [{ key: 'delete', icon: 'trash-solid', label: 'Delete', danger: true, onPress: () => setDeleting(true) }] : []),
      ];
  const pick = (emoji: string) => then(() => p.onReact(emoji))();
  const emoji = p.can.react && !p.m.redacted && !deleting;
  return { more, setMore, deleting, details, acts, pick, emoji };
}
type Held = ReturnType<typeof useHeld>;

function ActIcon({ a, size }: { a: Act; size: number }) {
  return <Icon name={a.icon as never} solid size={size} tone={a.danger ? 'danger' : 'foreground'} />;
}

/** Who wrote it and when; for an answer, how long the agent worked. The first thing of a held message. */
function Info({ p }: { p: CalmFocusProps }) {
  const took = p.steps.length ? tookWords(p.steps, p.m.ts) : '';
  return (
    <div className="rkc-calm-info" data-testid="calm-info">
      <CalmMark name={p.m.author.name} agent={!!p.m.author.agent} size={24} />
      <span className="rkc-calm-t is-bold is-one" style={{ fontSize: 15 }}>
        {p.mine ? 'You' : p.m.author.name}
      </span>
      <span className="rkc-calm-t is-muted is-one" style={{ flex: 'none' }}>
        {whenWords(p.m.ts)}
        {took ? ` · worked ${took}` : ''}
      </span>
    </div>
  );
}

/** The reactions the message was given: a press gives mine, or takes it back. */
function Given({ p, s }: { p: CalmFocusProps; s: Held }) {
  if (!p.m.reactions?.length || p.m.redacted) return null;
  return (
    <div className="rkc-calm-chips" data-testid="calm-given">
      {p.m.reactions.map((r) => (
        <button key={r.emoji} type="button" className={`rkc-calm-chip is-big${r.mine ? ' is-mine' : ''}`} aria-label={`${r.count} reacted`} disabled={!p.can.react} onClick={() => s.pick(r.emoji)}>
          <span>{showReaction(r.emoji)}</span>
          <span className="rkc-calm-t is-semi">{r.count}</span>
        </button>
      ))}
    </div>
  );
}

/** The first `n` emoji to offer: this device's favourites, PearKit's reaction set, then PearKit's list. */
function quickEmoji(favourites: string[], n: number): string[] {
  const out: string[] = [];
  const have = new Set<string>();
  for (const c of [...pillReactions(favourites, n), ...EMOJI_CATEGORIES[0]!.emojis.map((e) => e.char)]) {
    const shown = showReaction(c);
    if (have.has(shown)) continue;
    have.add(shown);
    out.push(c);
    if (out.length >= n) break;
  }
  return out;
}

/** The emoji: a few and a button for the rest, or (after that button) PearKit's whole list. */
function Emoji({ p, s, count, strip }: { p: CalmFocusProps; s: Held; count: number; strip?: boolean }) {
  const quick = useMemo(() => quickEmoji(p.favourites, count), [p.favourites, count]);
  const all = useMemo(() => EMOJI_CATEGORIES.flatMap((c) => c.emojis), []);
  const mine = (c: string) => !!p.m.reactions?.some((r) => r.mine && (isHeart(showReaction(c)) ? isHeart(r.emoji) || r.emoji === '+' : r.emoji === c));
  if (!s.emoji) return null;
  if (s.more) {
    return (
      <div className="rkc-calm-emoji is-open" data-testid="calm-emoji-all">
        {all.map((e, i) => (
          <button key={i} type="button" className="rkc-calm-e" aria-label={e.name} onClick={() => s.pick(e.char)}>
            {e.char}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className={strip ? 'rkc-calm-strip' : 'rkc-calm-emoji'} data-testid="calm-emoji">
      {quick.map((c, i) => (
        <button key={c} type="button" className={`rkc-calm-e${mine(c) ? ' is-mine' : ''}`} aria-label="React" data-testid={`calm-emoji-${i}`} onClick={() => s.pick(c)}>
          {showReaction(c)}
        </button>
      ))}
      <button type="button" className="rkc-calm-e" aria-label="More emoji" data-testid="calm-emoji-more" onClick={() => s.setMore(true)}>
        <Icon name="emoji-add" solid size={24} tone="muted" />
      </button>
    </div>
  );
}

/** What the agent did on the way to this answer: set apart from the answer, as code is from prose. */
function Process({ p, timeline }: { p: CalmFocusProps; timeline?: boolean }) {
  const first = p.steps[0]?.ts ?? p.m.ts;
  const n = p.steps.length;
  return (
    <div className={`rkc-calm-process${timeline ? ' is-timeline' : ''}`} data-testid="calm-process">
      <div className="rkc-calm-process-head">
        {p.option === 2 ? 'Thought for' : 'Worked'} {tookWords(p.steps, p.m.ts)} · {n} {n === 1 ? 'step' : 'steps'}
      </div>
      {p.steps.map((step) => {
        const part = stepParts(step, first);
        return (
          <div key={step.id} className={`rkc-calm-step${step.kind === 'ask' ? ' is-ask' : ''}`}>
            <span className="t">{part.at}</span>
            <span className="k">{part.tool}</span>
            <span className="w">{part.what}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The message itself, drawn again over the page. */
const Clone = React.forwardRef<HTMLDivElement, { p: CalmFocusProps; className?: string; style?: React.CSSProperties }>(function Clone({ p, className, style }, ref) {
  return (
    <div ref={ref} className={`rkc-calm-bubble is-clone${p.mine ? ' is-mine' : ''}${className ? ` ${className}` : ''}`} style={style} data-testid="calm-held">
      <CalmBody m={p.m} mine={p.mine} quoted={p.quoted} selectable={!p.touch} onLinkPress={p.onLinkPress} onOpenAttachment={p.onOpenAttachment} />
    </div>
  );
});

/** The message flies from where it was to where it is drawn now. */
function useFly(rect: DOMRect) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const to = el.getBoundingClientRect();
    if (!to.width) return;
    el.animate(
      [
        { transformOrigin: 'top left', transform: `translate(${rect.left - to.left}px, ${rect.top - to.top}px) scale(${rect.width / to.width})` },
        { transformOrigin: 'top left', transform: 'none' },
      ],
      { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
    // once, as it opens
  }, []);
  return ref;
}

/** A list of words to press, one under the other. */
function MenuList({ s, small }: { s: Held; small?: boolean }) {
  return (
    <div className={`rkc-calm-menu${small ? ' is-small' : ''}`} role="menu">
      {s.acts.map((a) => (
        <button key={a.key} type="button" role="menuitem" className="rkc-calm-item" data-testid={`calm-act-${a.key}`} onClick={a.onPress}>
          <ActIcon a={a} size={small ? 20 : 22} />
          <span className={`rkc-calm-t is-menu${a.danger ? ' is-danger' : ''}`} style={small ? { fontSize: 16 } : undefined}>
            {a.label}
          </span>
        </button>
      ))}
    </div>
  );
}

type Shut = (e: React.MouseEvent) => void;

/** 1: the message in the centre, the emoji in two rows, a glass list. */
function Centre({ p, s, shut }: { p: CalmFocusProps; s: Held; shut: Shut }) {
  const fly = useFly(p.rect);
  return (
    <div className="rkc-calm-col" onClick={shut}>
      <Info p={p} />
      {s.details ? <Process p={p} /> : null}
      <Clone ref={fly} p={p} style={{ alignSelf: p.mine ? 'flex-end' : 'flex-start', maxHeight: 'max(120px, min(38vh, calc(100vh - 610px)))', flex: 'none' }} />
      <Given p={p} s={s} />
      {s.emoji ? (
        <div className="rkc-calm-surface rkc-calm-in" style={{ flex: 'none' }}>
          <Emoji p={p} s={s} count={15} />
        </div>
      ) : null}
      <div className="rkc-calm-surface rkc-calm-in" style={{ flex: 'none', animationDelay: '.05s' }}>
        <MenuList s={s} />
      </div>
    </div>
  );
}

/** 2: the message where it was, a small menu at its side; Details is a sheet. */
function Anchored({ p, s }: { p: CalmFocusProps; s: Held }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(p.rect.top);
  const W = window.innerWidth;
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    setTop(Math.max(56, Math.min(p.rect.top, window.innerHeight - h - 96)));
  }, [p.rect, s.more, s.deleting, s.details]);
  if (s.details) {
    return (
      <div className="rkc-calm-surface rkc-calm-sheet" data-testid="calm-sheet">
        <div className="rkc-calm-handle" />
        <Info p={p} />
        <Process p={p} />
        <div className="rkc-calm-surface" style={{ flex: 'none' }}>
          <MenuList s={s} small />
        </div>
      </div>
    );
  }
  const width = Math.min(W - 24, Math.max(p.rect.width, 264));
  const side = p.mine ? { right: Math.max(12, W - p.rect.right) } : { left: Math.max(12, Math.min(p.rect.left, W - width - 12)) };
  return (
    <div ref={ref} className={`rkc-calm-anchor ${p.mine ? 'is-mine' : 'is-theirs'}`} style={{ top, width, ...side, transition: 'top .28s cubic-bezier(.2,.8,.2,1)' }}>
      <Clone p={p} style={{ width: p.rect.width, maxHeight: '40vh', flex: 'none' }} />
      <div className="rkc-calm-surface rkc-calm-pop">
        <div className="rkc-calm-pop-head">
          <Info p={p} />
        </div>
        {p.m.reactions?.length ? (
          <div style={{ padding: '6px 10px 0' }}>
            <Given p={p} s={s} />
          </div>
        ) : null}
        <Emoji p={p} s={s} count={5} strip />
        <MenuList s={s} small />
      </div>
    </div>
  );
}

/** 3: the message as a card, round buttons under it; Details turns the card over. */
function Card({ p, s, shut }: { p: CalmFocusProps; s: Held; shut: Shut }) {
  const fly = useFly(p.rect);
  return (
    <div className="rkc-calm-col" onClick={shut}>
      <Info p={p} />
      {s.emoji ? (
        <div className="rkc-calm-surface rkc-calm-in" style={{ flex: 'none' }}>
          <Emoji p={p} s={s} count={7} />
        </div>
      ) : null}
      <div ref={fly} className="rkc-calm-flip" style={{ flex: 'none' }}>
        <div className={`rkc-calm-card${s.details ? ' is-turned' : ''}`}>
          <div className="rkc-calm-face">
            <Clone p={p} style={{ width: '100%' }} />
          </div>
          <div className="rkc-calm-face is-back">{p.steps.length ? <Process p={p} /> : null}</div>
        </div>
      </div>
      <Given p={p} s={s} />
      <div className="rkc-calm-rounds rkc-calm-in" style={{ animationDelay: '.05s' }}>
        {s.acts.map((a) => (
          <button key={a.key} type="button" className="rkc-calm-round" data-testid={`calm-act-${a.key}`} onClick={a.onPress}>
            <span>
              <ActIcon a={a} size={24} />
            </span>
            <span className={`rkc-calm-t is-semi${a.danger ? ' is-danger' : ''}`} style={{ fontSize: 14.5 }}>
              {a.label}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** 4: the message ringed in place, a drawer of tiles from the bottom (from the side on a wide window). */
function Drawer({ p, s }: { p: CalmFocusProps; s: Held }) {
  const sheet = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; max: number } | null>(null);
  const W = window.innerWidth;
  const wide = W >= 900;
  useLayoutEffect(() => {
    const measure = () => {
      const H = window.innerHeight;
      const taken = wide ? 0 : (sheet.current?.offsetHeight ?? 0);
      const max = Math.max(72, H - taken - 56 - 14);
      const h = Math.min(p.rect.height, max);
      setBox({ top: Math.max(56, Math.min(p.rect.top, H - taken - h - 14)), max });
    };
    measure();
    if (typeof ResizeObserver === 'undefined' || !sheet.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(sheet.current);
    return () => ro.disconnect();
  }, [p.rect, wide]);
  const left = wide ? Math.max(12, Math.min(p.rect.left, W - 380 - 16 - p.rect.width)) : p.rect.left;
  return (
    <>
      <Clone p={p} className="rkc-calm-ring" style={{ position: 'fixed', left, top: box?.top ?? p.rect.top, width: p.rect.width, maxHeight: box?.max, transition: 'top .3s cubic-bezier(.2,.8,.2,1)' }} />
      <div ref={sheet} className="rkc-calm-surface rkc-calm-sheet" data-testid="calm-sheet">
        <div className="rkc-calm-handle" />
        <Info p={p} />
        <Given p={p} s={s} />
        <Emoji p={p} s={s} count={15} />
        <div className="rkc-calm-tiles">
          {s.acts.map((a) => (
            <button key={a.key} type="button" className="rkc-calm-tile" data-testid={`calm-act-${a.key}`} onClick={a.onPress}>
              <ActIcon a={a} size={24} />
              <span className={`rkc-calm-t is-menu${a.danger ? ' is-danger' : ''}`}>{a.label}</span>
            </button>
          ))}
        </div>
        {s.details ? <Process p={p} timeline /> : null}
      </div>
    </>
  );
}

function HeldView(p: CalmFocusProps) {
  const s = useHeld(p);
  const opened = useRef(Date.now());
  // a press beside the message closes it; not the end of the very press that opened it
  const shut: Shut = (e) => {
    if (e.target === e.currentTarget && Date.now() - opened.current > 400) p.onClose();
  };
  const scrim = p.option === 1 ? 'is-blur' : p.option === 4 ? 'is-dim' : 'is-soft';
  return (
    <div className={`rkc-calm-focus ${scrim}`} onClick={shut} data-testid="calm-focus">
      {p.option === 2 ? <Anchored p={p} s={s} /> : p.option === 3 ? <Card p={p} s={s} shut={shut} /> : p.option === 4 ? <Drawer p={p} s={s} /> : <Centre p={p} s={s} shut={shut} />}
      <button type="button" className="rkc-calm-back" aria-label="Back" data-testid="calm-back" onClick={p.onClose}>
        <Icon name="chevron-left" solid size={26} />
      </button>
    </div>
  );
}

/** Options 1-4: the held message over the page. */
export function CalmFocus(p: CalmFocusProps) {
  if (p.option === 5) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={p.onClose}>
      <HeldView {...p} />
    </Modal>
  );
}

/** Option 5: the same, under the message where it is; a press anywhere else closes it. */
export function CalmInline(p: CalmFocusProps) {
  const s = useHeld(p);
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(p.onClose);
  close.current = p.onClose;
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('rkc-calm-inline');
    const out = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.rkc-calm-row.is-open')) close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    const t = window.setTimeout(() => {
      document.addEventListener('pointerdown', out, true);
      ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }, 60);
    document.addEventListener('keydown', key);
    return () => {
      window.clearTimeout(t);
      root.classList.remove('rkc-calm-inline');
      document.removeEventListener('pointerdown', out, true);
      document.removeEventListener('keydown', key);
    };
  }, []);
  // Details opens under the words: bring its end into view too
  useEffect(() => {
    if (!s.details) return;
    const t = window.setTimeout(() => ref.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), 80);
    return () => window.clearTimeout(t);
  }, [s.details]);
  return (
    <div ref={ref} className="rkc-calm-inline-panel" data-testid="calm-inline">
      <Info p={p} />
      <Given p={p} s={s} />
      <Emoji p={p} s={s} count={7} strip />
      <div className="rkc-calm-words-row">
        {s.acts.map((a) => (
          <button key={a.key} type="button" className="rkc-calm-word" data-testid={`calm-act-${a.key}`} onClick={a.onPress}>
            <span className={`rkc-calm-t is-menu${a.danger ? ' is-danger' : ''}`}>{a.label}</span>
          </button>
        ))}
        <button type="button" className="rkc-calm-word" data-testid="calm-back" onClick={p.onClose}>
          <span className="rkc-calm-t is-menu is-muted">Close</span>
        </button>
      </div>
      {s.details ? <Process p={p} /> : null}
    </div>
  );
}
