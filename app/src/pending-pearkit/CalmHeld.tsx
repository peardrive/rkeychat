/**
 * A held message of the calm conversation (calm.ts): the message, and what can be done with it. Guy, 2026-12-19: "if
 * you're trying to get the options menu for a comment, you see the comment and the options menu, that's basically it.
 * You have your back control ... you just see what you need when you need it".
 *
 * The one way, his mix of the five that were proposed (2026-12-20), top to bottom, all of it on the screen:
 *  - who wrote it, as over a message in the conversation ("the label of who it was just above the message");
 *  - the message where it was, with the reactions it was given;
 *  - the emoji on one line in a pill, the seven this device uses most and a button for the rest ("one big oval ...
 *    a big wide pill"); that button opens every emoji in a small list that scrolls, with a search under it;
 *  - a small list: when it was posted (and how long its agent worked) on top, then Reply, Copy, Details, Delete;
 *    a message that carries files also has "Forward to a space…" (Guy, 2026-12-25: a file into another project;
 *    2027-01-01: "Share to" read as the phone's own share list).
 *    Delete asks which kind.
 * Details is a page of its own ("almost like a note"): the steps and the whole post, its words to select and copy,
 * and only the way back, which returns to the list.
 *
 * A pop-up, so it goes through PearKit's AppModal. The emoji are PearKit's own lists and this device's favourites;
 * none is written here. Staged for PearKit, which has no held message yet (its MessageActions stand under the row).
 */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppModal as Modal, EMOJI_CATEGORIES, Icon, SearchField, isHeart, pillReactions, searchEmoji, showReaction, useKeyboardInset, type ChatAttachment, type ChatMessage } from '../kit';
import { heldWords, stepParts, whenWords, workWords, type CalmStep } from './calm';
import { CalmBody, CalmChips, CalmMark } from './CalmRow';

export interface CalmHeldProps {
  m: ChatMessage;
  mine: boolean;
  /** Where the message is in the conversation, on the screen. */
  rect: DOMRect;
  quoted: ChatMessage[];
  /** What the agent did before this answer. */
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
  /** The message carries files: share them into another project or conversation. Left out, there is no such line. */
  onShareTo?: () => void;
}

type Act = { key: string; icon: string; label: string; danger?: boolean; onPress: () => void };

/** How many emoji stand on the one line, before the button for the rest. */
const QUICK = 7;
/** Steps shown on the Details page before "Show all". */
const STEPS_SHOWN = 8;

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

/** Who wrote it: the same line as over a message in the conversation. */
function Who({ p }: { p: CalmHeldProps }) {
  return (
    <div className="rkc-calm-who is-still" data-testid="calm-who">
      <CalmMark name={p.m.author.name} agent={!!p.m.author.agent} size={20} />
      <span className="rkc-calm-t is-name">{p.mine ? 'You' : p.m.author.name}</span>
    </div>
  );
}

/** The emoji on one line, in a pill: a press gives mine, or takes it back. */
function Pill({ p, onPick, onMore }: { p: CalmHeldProps; onPick: (emoji: string) => void; onMore: () => void }) {
  const quick = useMemo(() => quickEmoji(p.favourites, QUICK), [p.favourites]);
  const mine = (c: string) => !!p.m.reactions?.some((r) => r.mine && (isHeart(showReaction(c)) ? isHeart(r.emoji) || r.emoji === '+' : r.emoji === c));
  return (
    <div className="rkc-calm-surface rkc-calm-pill" role="toolbar" data-testid="calm-emoji">
      {quick.map((c, i) => (
        <button key={c} type="button" className={`rkc-calm-e${mine(c) ? ' is-mine' : ''}`} aria-label="React" data-testid={`calm-emoji-${i}`} onClick={() => onPick(c)}>
          {showReaction(c)}
        </button>
      ))}
      <button type="button" className="rkc-calm-e" aria-label="More emoji" data-testid="calm-emoji-more" onClick={onMore}>
        <Icon name="emoji-add" solid size={22} tone="muted" />
      </button>
    </div>
  );
}

/** Every emoji: a small list that scrolls by itself, and a search under it. */
function Every({ p, onPick }: { p: CalmHeldProps; onPick: (emoji: string) => void }) {
  const [query, setQuery] = useState('');
  const all = useMemo(() => {
    const out: string[] = [];
    const have = new Set<string>();
    for (const c of [...p.favourites.map(showReaction), ...EMOJI_CATEGORIES.flatMap((cat) => cat.emojis.map((e) => e.char))]) {
      if (have.has(c)) continue;
      have.add(c);
      out.push(c);
    }
    return out;
  }, [p.favourites]);
  const asked = query.trim();
  const list = useMemo(() => (asked ? searchEmoji(asked) : all), [asked, all]);
  return (
    <div className="rkc-calm-surface rkc-calm-panel" data-testid="calm-emoji-all">
      <div className="rkc-calm-all" data-testid="calm-emoji-grid">
        {list.map((c) => (
          <button key={c} type="button" className="rkc-calm-e" aria-label="React" onClick={() => onPick(c)}>
            {c}
          </button>
        ))}
        {!list.length ? <span className="rkc-calm-t is-small is-muted rkc-calm-all-none">Nothing called "{asked}".</span> : null}
      </div>
      <div className="rkc-calm-find">
        <SearchField value={query} onChangeText={setQuery} placeholder="Search emoji" clearable onClear={() => setQuery('')} inputStyle={{ fontSize: 16 }} testID="calm-emoji-search" />
      </div>
    </div>
  );
}

/** The small list: when it was posted on top, then the words to press. */
function List({ p, acts }: { p: CalmHeldProps; acts: Act[] }) {
  return (
    <div className="rkc-calm-surface rkc-calm-pop" role="menu" data-testid="calm-list">
      <div className="rkc-calm-when" data-testid="calm-when">
        <span className="rkc-calm-t is-small is-muted">{heldWords(p.m.ts, p.steps)}</span>
      </div>
      {acts.map((a) => (
        <button key={a.key} type="button" role="menuitem" className="rkc-calm-item" data-testid={`calm-act-${a.key}`} onClick={a.onPress}>
          <Icon name={a.icon as never} solid size={19} tone={a.danger ? 'danger' : 'foreground'} />
          <span className={`rkc-calm-t is-menu${a.danger ? ' is-danger' : ''}`}>{a.label}</span>
        </button>
      ))}
    </div>
  );
}

/** What the agent did on the way to this answer: set apart from the answer, as code is from prose. */
function Process({ p }: { p: CalmHeldProps }) {
  const [all, setAll] = useState(false);
  const first = p.steps[0]?.ts ?? p.m.ts;
  const shown = all ? p.steps : p.steps.slice(0, STEPS_SHOWN);
  return (
    <div className="rkc-calm-process" data-testid="calm-process">
      <div className="rkc-calm-process-head">{workWords(p.steps, p.m.ts)}</div>
      {shown.map((step) => {
        const part = stepParts(step, first);
        return (
          <div key={step.id} className={`rkc-calm-step${step.kind === 'ask' ? ' is-ask' : ''}`}>
            <span className="t">{part.at}</span>
            <span className="k">{part.tool}</span>
            <span className="w">{part.what}</span>
          </div>
        );
      })}
      {shown.length < p.steps.length ? (
        <button type="button" className="rkc-calm-more" data-testid="calm-process-all" onClick={() => setAll(true)}>
          <span className="rkc-calm-t is-small is-semi">Show all {p.steps.length}</span>
        </button>
      ) : null}
    </div>
  );
}

function Back({ onPress, at }: { onPress: () => void; at?: React.Ref<HTMLButtonElement> }) {
  return (
    <button ref={at} type="button" className="rkc-calm-back" aria-label="Back" data-testid="calm-back" onClick={onPress}>
      <Icon name="chevron-left" solid size={26} />
    </button>
  );
}

/**
 * Details: the whole post as a page of its own, like a note. Who and when, what the agent did, then the words, which
 * can be selected and copied. Nothing to press but the way back.
 */
function Page({ p, onBack }: { p: CalmHeldProps; onBack: () => void }) {
  return (
    <div className="rkc-calm-page" data-testid="calm-details">
      <div className="rkc-calm-page-body">
        <div className="rkc-calm-page-in">
          <div className="rkc-calm-page-head">
            <CalmMark name={p.m.author.name} agent={!!p.m.author.agent} size={28} />
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
              <span className="rkc-calm-t is-bold is-one" style={{ fontSize: 16 }}>
                {p.mine ? 'You' : p.m.author.name}
              </span>
              <span className="rkc-calm-t is-small is-muted" data-testid="calm-details-when">
                {whenWords(p.m.ts)}
              </span>
            </div>
          </div>
          {p.steps.length ? <Process p={p} /> : null}
          <div data-testid="calm-details-post">
            <CalmBody m={p.m} mine={p.mine} quoted={p.quoted} selectable onLinkPress={p.onLinkPress} onOpenAttachment={p.onOpenAttachment} />
          </div>
        </div>
      </div>
      <Back onPress={onBack} />
    </div>
  );
}

/** The held message over the page. */
export function CalmHeld(p: CalmHeldProps) {
  const [more, setMore] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [details, setDetails] = useState(false);
  const { inset, visible } = useKeyboardInset();
  const opened = useRef(Date.now());
  const column = useRef<HTMLDivElement>(null);
  const clone = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; max: number } | null>(null);
  // a post too long for the screen scrolls inside its own frame; its last line fades while there is more under it
  const [cut, setCut] = useState(false);
  const readCut = () => {
    const el = words.current;
    if (el) setCut(el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  };

  const then = (what: () => void) => () => {
    what();
    p.onClose();
  };
  const gone = !!p.m.redacted;
  const acts: Act[] = deleting
    ? [
        { key: 'for-me', icon: 'trash-solid', label: 'For me', danger: true, onPress: then(p.onDeleteForMe) },
        ...(p.can.forEveryone && !gone ? [{ key: 'for-everyone', icon: 'users-solid', label: 'For everyone', danger: true, onPress: then(p.onDeleteForEveryone) }] : []),
        { key: 'keep', icon: 'chevron-left', label: 'Keep', onPress: () => setDeleting(false) },
      ]
    : [
        ...(p.can.reply && !gone ? [{ key: 'reply', icon: 'reply', label: 'Reply', onPress: then(p.onReply) }] : []),
        ...(p.m.text && !gone ? [{ key: 'copy', icon: 'copy', label: 'Copy', onPress: then(p.onCopy) }] : []),
        ...(p.onShareTo && !gone ? [{ key: 'share-to', icon: 'export-solid', label: 'Forward to a space…', onPress: then(p.onShareTo) }] : []),
        ...(!gone ? [{ key: 'details', icon: 'list-solid', label: 'Details', onPress: () => setDetails(true) }] : []),
        ...(p.can.forMe ? [{ key: 'delete', icon: 'trash-solid', label: 'Delete', danger: true, onPress: () => setDeleting(true) }] : []),
      ];
  const pick = (emoji: string) => then(() => p.onReact(emoji))();
  const emoji = p.can.react && !gone && !deleting;
  // one step back: from the page to the list, from every emoji to the one line, then out
  const stepBack = () => (details ? setDetails(false) : more ? setMore(false) : p.onClose());
  // a press beside the message closes it; not the end of the very press that opened it
  const shut = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget && Date.now() - opened.current > 400) p.onClose();
  };

  // where the column stands: the message where it was, moved only as far as it takes for all of it to be on the
  // screen, above the back button and above the keyboard
  const W = typeof window === 'undefined' ? 0 : window.innerWidth;
  useLayoutEffect(() => {
    if (details) return;
    const place = () => {
      const col = column.current;
      if (!col) return;
      const H = window.innerHeight - inset;
      const floor = Math.min(H - 10, (back.current?.getBoundingClientRect().top ?? H) - 10);
      // a phone's keyboard may also slide the page up under the top of the screen: what is seen starts lower then
      const slid = Math.max(0, H - (visible ?? H));
      const roof = slid + (p.touch ? 56 : 16);
      const max = Math.max(160, floor - roof);
      const over = clone.current?.offsetTop ?? 0;
      const h = Math.min(col.offsetHeight, max);
      const top = Math.max(roof, Math.min(p.rect.top - over, floor - h));
      setBox((b) => (b && b.top === top && b.max === max ? b : { top, max }));
      readCut();
    };
    place();
    if (typeof ResizeObserver === 'undefined' || !column.current) return;
    const ro = new ResizeObserver(place);
    ro.observe(column.current);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [p.rect, p.touch, inset, visible, more, deleting, details]);
  const width = Math.min(W - 24, Math.max(p.rect.width, 332));
  const side = p.mine ? { right: Math.max(12, W - p.rect.right) } : { left: Math.max(12, Math.min(p.rect.left, W - width - 12)) };
  return (
    <Modal transparent visible animationType="none" onRequestClose={stepBack}>
      {details ? (
        <Page p={p} onBack={() => setDetails(false)} />
      ) : (
        <div className="rkc-calm-focus is-soft" onClick={shut} data-testid="calm-focus">
          <div
            ref={column}
            className={`rkc-calm-anchor ${p.mine ? 'is-mine' : 'is-theirs'}`}
            style={{ top: box?.top ?? p.rect.top, maxHeight: box?.max, width, ...side, visibility: box ? undefined : 'hidden', transition: box ? 'top .28s cubic-bezier(.2,.8,.2,1)' : undefined }}
            onClick={shut}
          >
            <Who p={p} />
            <div ref={clone} className="rkc-calm-msg is-held" style={{ alignSelf: p.mine ? 'flex-end' : 'flex-start' }}>
              <div ref={words} className={`rkc-calm-bubble is-clone${p.mine ? ' is-mine' : ''}${cut ? ' is-cut' : ''}`} style={{ width: p.rect.width }} onScroll={readCut} data-testid="calm-held">
                <CalmBody m={p.m} mine={p.mine} quoted={p.quoted} selectable={!p.touch} onLinkPress={p.onLinkPress} onOpenAttachment={p.onOpenAttachment} />
              </div>
              <CalmChips m={p.m} onReact={p.can.react ? pick : undefined} />
            </div>
            {emoji ? more ? <Every p={p} onPick={pick} /> : <Pill p={p} onPick={pick} onMore={() => setMore(true)} /> : null}
            {/* every emoji takes the list's room: all of it stays on the screen */}
            {more ? null : <List p={p} acts={acts} />}
          </div>
          <Back at={back} onPress={stepBack} />
        </div>
      )}
    </Modal>
  );
}
