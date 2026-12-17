/**
 * The proposal `fixword` (Guy, 2026-12-16 evening: "the ONLY thing needed is for me to be able to right click or maybe
 * just highlight a word in the normal text field and then hit an option ... that says 'fix transcriber' ... and it
 * saves a rule to replace it with something else. But there should be no new text blocks or windows or modals at all").
 *
 * The same way under all five: the misheard word is put right in the message field itself, by typing over it; the
 * pair (heard → meant) goes into the one list of Settings › Dictation. What differs is what you press:
 *  1 Fix button  (his words): a word selected, a "Fix transcriber" button beside the mic; then type it right.
 *  2 Always?     (iOS autocorrect; Guy picked it, 2026-12-17, and drew it further): retype a dictated word and
 *                 "Always? pair core = pearcore" appears over the mic. Move away and it stays a few seconds, a small ring
 *                 in its corner running out, then fades. Pressed, the rule is kept and put in across this message at
 *                 once: each word it changed carries a teal dotted line (like a spell check's, its own colour), and so
 *                 does every word a kept rule changes in dictation. Tap a marked word: "Revert" puts back what was heard.
 *  3 Callout     (the phone's own edit menu; a right click on a computer): "Fix transcriber" just over the word.
 *  4 Teach key   (a highlighter): a word selected, the mic turns into a pencil; press it, type, press the tick.
 *  5 By itself   (a keyboard that learns your words): no button: a dictated word you retyped is learned when it is sent.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, View } from 'react-native';
import { Icon, Text } from '../kit';
import { teachFix, type Spoken } from '../pending-pearkit/Dictate';

type Field = HTMLTextAreaElement | null;
/** One edit in progress: the text before it, where it starts, how much was taken out and what was typed in. */
interface Edit {
  orig: string;
  start: number;
  removed: number;
  inserted: string;
}
const WORD = /[\p{L}\p{N}'’-]/u;
/** The whole words around [a, b) of `text`. */
function words(text: string, a: number, b: number): string {
  while (a > 0 && WORD.test(text[a - 1])) a--;
  while (b < text.length && WORD.test(text[b])) b++;
  return text.slice(a, b).trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}
/** What changed between two versions of the field: one span replaced. */
function diff(a: string, b: string) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { at: s, removed: a.length - s - e, inserted: b.slice(s, b.length - e) };
}

export interface FixWordSlots {
  /** Beside the mic (options 1 and 2). */
  trailing: React.ReactNode;
  /** In the mic's place (option 4). */
  mic: React.ReactNode | null;
  /** Over the word (option 3), drawn on the page. */
  callout: React.ReactNode;
  /** Before a message goes: a fix being written is kept (1, 3, 4), or a retyped dictated word learned (5). */
  beforeSend: () => void;
  /** Dictated words just went into the field (option 2 marks the fixed ones). Call before the draft changes. */
  spokenIn: (text: string, spoken?: Spoken) => void;
  /** Option 2's offer as a small chip, for a field that places it itself (the proposal `writer`), and the place in the
   *  text it is about. */
  chip?: React.ReactNode;
  chipAt?: number | null;
}

/** A word a kept rule changed in the field: where it is now, and what was heard. */
interface Mark { start: number; end: number; heard: string; meant: string; fresh?: boolean }
/** How long the offer stays once you move away (option 2), and its fade at the end. */
const LINGER = 4000;
/** The marks' colour: not a spell check's red nor a grammar check's blue. */
const TEAL = '#2dd4bf';
const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function useFixWord(
  option: number,
  { field, draft, setDraft, spoken, onSaved }: { field: React.RefObject<unknown>; draft: string; setDraft: (t: string) => void; spoken: () => boolean; onSaved: (heard: string, meant: string) => void },
): FixWordSlots {
  const el = () => field.current as Field;
  // the selection in the field, and the last one that held something (a press elsewhere clears it)
  const [sel, setSel] = useState<[number, number] | null>(null);
  const lastSel = useRef<[number, number] | null>(null);
  // a fix asked for: the words that were selected; then what was typed over them
  const [armed, setArmed] = useState<{ heard: string; start: number; end: number } | null>(null);
  const edit = useRef<Edit | null>(null);
  const prev = useRef(draft);
  const [, bump] = useState(0);
  // option 2: where the caret rests (null while a selection is made or the field is left), and the marked words
  const [caret, setCaret] = useState<number | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);

  useEffect(() => {
    if (!option) return;
    const read = () => {
      const t = el();
      if (!t || document.activeElement !== t) {
        setCaret(null);
        return setSel(null);
      }
      setCaret(t.selectionEnd === t.selectionStart ? t.selectionStart : null);
      const s: [number, number] | null = t.selectionEnd > t.selectionStart ? [t.selectionStart, t.selectionEnd] : null;
      setSel(s);
      if (s) lastSel.current = s;
    };
    // 3, on a computer: a right click on a selected word is answered by the callout, not the browser's menu
    const menu = (ev: MouseEvent) => {
      const t = el();
      if (option === 3 && t && ev.target === t && t.selectionEnd > t.selectionStart) ev.preventDefault();
    };
    const left = () => setTimeout(read, 0);
    document.addEventListener('selectionchange', read);
    document.addEventListener('contextmenu', menu);
    document.addEventListener('focusout', left);
    return () => {
      document.removeEventListener('focusout', left);
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('contextmenu', menu);
    };
  }, [option]); // eslint-disable-line react-hooks/exhaustive-deps

  // follow the edits: typing letter by letter after a replacement is one edit
  useEffect(() => {
    const a = prev.current;
    prev.current = draft;
    if (!option || a === draft) return;
    if (!draft) {
      edit.current = null;
      setArmed(null);
      setMarks([]);
      return bump((n) => n + 1);
    }
    const d = diff(a, draft);
    // the marks move with the words around them; one the edit touches is gone
    const by = d.inserted.length - d.removed;
    setMarks((ms) => (ms.length ? ms.flatMap((m) => (d.at >= m.end ? [m] : d.at + d.removed <= m.start ? [{ ...m, start: m.start + by, end: m.end + by }] : [])) : ms));
    const e = edit.current;
    if (e && d.removed === 0 && d.at === e.start + e.inserted.length) e.inserted += d.inserted;
    else if (e && d.inserted === '' && d.at >= e.start && d.at + d.removed === e.start + e.inserted.length && d.removed <= e.inserted.length) e.inserted = e.inserted.slice(0, e.inserted.length - d.removed);
    else if (e && !e.inserted && d.inserted === '' && d.at + d.removed === e.start) {
      e.start = d.at;
      e.removed += d.removed;
    } else if (e && !e.inserted && d.removed === 0 && d.at === e.start) e.inserted = d.inserted;
    else edit.current = d.removed > 0 ? { orig: a, start: d.at, removed: d.removed, inserted: d.inserted } : null;
    bump((n) => n + 1);
  }, [draft, option]);

  // the pair the latest edit makes: the whole words taken out, the whole words typed in
  const e = edit.current;
  const pair = (() => {
    if (!e || !e.inserted.trim()) return null;
    const heard = armed ? armed.heard : words(e.orig, e.start, e.start + e.removed);
    const meant = words(draft, e.start, e.start + e.inserted.length);
    if (!heard || !meant || heard.toLowerCase() === meant.toLowerCase()) return null;
    return { heard, meant };
  })();

  const save = (p: { heard: string; meant: string }) => {
    void teachFix(p.heard, p.meant);
    onSaved(p.heard, p.meant);
    edit.current = null;
    setArmed(null);
    bump((n) => n + 1);
  };
  // "Fix transcriber": the selected words are what was heard; the selection stays, so what is typed goes over it
  const arm = () => {
    const t = el();
    const s = (t && t.selectionEnd > t.selectionStart ? [t.selectionStart, t.selectionEnd] : lastSel.current) as [number, number] | null;
    if (!t || !s) return;
    const heard = words(draft, s[0], s[1]);
    if (!heard) return;
    edit.current = null;
    setArmed({ heard, start: s[0], end: s[1] });
    t.focus();
    t.setSelectionRange(s[0], s[1]);
  };

  const beforeSend = () => {
    if (pair && (armed || (option === 5 && spoken()))) save(pair);
    else {
      edit.current = null;
      setArmed(null);
    }
  };
  // ---- option 2 ----
  // put text in the field ourselves (the rule across the message, a revert): no edit to follow, the caret kept
  const put = (text: string, ms: Mark[], at: number) => {
    prev.current = text;
    edit.current = null;
    setMarks(ms);
    setDraft(text);
    requestAnimationFrame(() => {
      const t = el();
      if (t && document.activeElement === t) t.setSelectionRange(at, at);
    });
  };
  const spokenIn = (text: string, sp?: Spoken) => {
    if (option !== 2 || !sp) return;
    prev.current = text;
    edit.current = null;
    const ms: Mark[] = [];
    let at = sp.at;
    for (const pc of sp.pieces) {
      if (pc.fixed) {
        const word = pc.text.replace(/[.,!?;:]+$/, '');
        ms.push({ start: at, end: at + word.length, heard: pc.fixed.replace(/[.,!?;:]+$/, ''), meant: word });
      }
      at += pc.text.length + 1;
    }
    setMarks((old) => [...old.filter((m) => m.end <= sp.at), ...ms]);
  };
  // what to offer: a marked word the caret is in (Revert), or a dictated word just retyped (Always?)
  const inMark = caret == null ? null : marks.find((m) => caret >= m.start && caret <= m.end) ?? null;
  const editEnd = e ? e.start + e.inserted.length : -1;
  const want: Offer | null =
    option !== 2 ? null : inMark ? { kind: 'revert', mark: inMark } : pair && spoken() && caret != null && caret >= (e?.start ?? 0) && caret <= editEnd ? { kind: 'always', ...pair, at: editEnd } : null;
  const wantKey = !want ? '' : want.kind === 'revert' ? `r${want.mark.start}:${want.mark.heard}` : `a${want.heard}=${want.meant}`;
  const [offer, setOffer] = useState<Offer | null>(null);
  const [leaving, setLeaving] = useState(0); // when the countdown began (0: not counting)
  useEffect(() => {
    if (option !== 2) return;
    if (want) {
      setOffer(want);
      setLeaving(0);
    } else if (offer) setLeaving(Date.now());
  }, [wantKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => {
      setOffer(null);
      setLeaving(0);
    }, LINGER);
    return () => clearTimeout(t);
  }, [leaving]);
  // Always: kept, then put in across this message at once, each word it changed marked
  const always = () => {
    if (offer?.kind !== 'always') return;
    const { heard, meant } = offer;
    void teachFix(heard, meant);
    onSaved(heard, meant);
    setArmed(null);
    setOffer(null);
    setLeaving(0);
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escape(heard)}(?![\\p{L}\\p{N}])`, 'giu');
    const hits = [...draft.matchAll(re)].map((h) => ({ i: h.index ?? 0, n: h[0].length, was: h[0] }));
    if (!hits.length) return;
    // how far a place in the old text moves: every hit before it changes length
    const shift = (pos: number) => hits.reduce((n, h) => (h.i + h.n <= pos ? n + meant.length - h.n : n), 0);
    let out = '';
    let last = 0;
    const made: Mark[] = [];
    for (const h of hits) {
      out += draft.slice(last, h.i);
      made.push({ start: out.length, end: out.length + meant.length, heard: h.was, meant, fresh: true });
      out += meant;
      last = h.i + h.n;
    }
    out += draft.slice(last);
    const kept = marks
      .filter((m) => !hits.some((h) => h.i < m.end && h.i + h.n > m.start))
      .map((m) => ({ ...m, start: m.start + shift(m.start), end: m.end + shift(m.start), fresh: false }));
    const t = el();
    const cur = t && document.activeElement === t ? t.selectionStart : draft.length;
    put(out, [...kept, ...made].sort((x, y) => x.start - y.start), cur + shift(cur));
  };
  // Revert: what was heard, back in this one place (the rule stays)
  const revert = () => {
    if (offer?.kind !== 'revert') return;
    const m = marks.find((x) => x.start === offer.mark.start && x.heard === offer.mark.heard);
    setOffer(null);
    setLeaving(0);
    if (!m) return;
    const by = m.heard.length - (m.end - m.start);
    const text = draft.slice(0, m.start) + m.heard + draft.slice(m.end);
    put(text, marks.filter((x) => x !== m).map((x) => (x.start >= m.end ? { ...x, start: x.start + by, end: x.end + by } : x)), m.start + m.heard.length);
  };

  const blank: FixWordSlots = { trailing: null, mic: null, callout: null, beforeSend, spokenIn };
  if (!option) return blank;

  const selected = !!sel && !!words(draft, sel[0], sel[1]);
  const keep = { onMouseDown: (ev: React.MouseEvent) => ev.preventDefault() } as object;

  // what the one button says: ask, wait for the right word, keep it
  const step: 'ask' | 'type' | 'keep' | null = armed ? (pair ? 'keep' : 'type') : selected ? 'ask' : null;
  const press = () => (step === 'ask' ? arm() : step === 'keep' && pair ? save(pair) : undefined);
  const label = step === 'ask' ? 'Fix transcriber' : step === 'type' ? 'Type it right' : pair ? `Always “${pair.meant}”` : '';

  if (option === 1) {
    return {
      ...blank,
      trailing: step ? <Pill label={label} icon={step === 'keep' ? 'check-solid' : 'pencil-solid'} faint={step === 'type'} onPress={press} keep={keep} testID="fixword-button" /> : null,
    };
  }
  if (option === 2)
    return {
      ...blank,
      trailing: <Linger offer={offer} leaving={leaving} onAlways={always} onRevert={revert} keep={keep} />,
      chip: <Linger inline offer={offer} leaving={leaving} onAlways={always} onRevert={revert} keep={keep} />,
      chipAt: offer ? (offer.kind === 'revert' ? offer.mark.end : offer.at) : null,
      callout: <Marks field={el()} marks={marks} draft={draft} />,
    };
  if (option === 3) {
    return { ...blank, callout: step ? <Callout field={el()} at={armed ? (edit.current ? edit.current.start + edit.current.inserted.length : armed.end) : sel?.[1] ?? 0} label={label} faint={step === 'type'} onPress={press} /> : null };
  }
  if (option === 4) {
    return {
      ...blank,
      mic: step ? (
        <Pressable
          onPress={press}
          accessibilityRole="button"
          accessibilityLabel={label}
          testID="fixword-key"
          className="rkc-gbtn rkc-glass-dark items-center justify-center rounded-full"
          style={{ width: 44, height: 44, borderWidth: armed ? 1.5 : 0, borderColor: 'rgba(240,196,64,.75)' }}
          {...keep}
        >
          <Icon name={(step === 'keep' ? 'check-solid' : 'pencil-solid') as never} size={20} tone={armed ? 'primary' : 'icon-strong'} emboss />
        </Pressable>
      ) : null,
    };
  }
  // 5: nothing to press
  return blank;
}

function Pill({ label, icon, onPress, faint, keep, testID }: { label: string; icon: string; onPress: () => void; faint?: boolean; keep: object; testID: string }) {
  // over the mic and Send, right-aligned, so the field keeps its width
  return (
    <View style={{ width: 0, alignSelf: 'stretch', position: 'relative', marginLeft: -6 }}>
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      className="rkc-gbtn rkc-glass-dark flex-row items-center gap-1.5 rounded-full px-3.5"
      style={{ position: 'absolute', right: -94, bottom: 52, height: 40, opacity: faint ? 0.6 : 1, animation: 'rkc-glass-in .22s both', whiteSpace: 'nowrap' } as object}
      {...keep}
    >
      <Icon name={icon as never} size={15} tone="icon-strong" emboss />
      <Text variant="caption" weight="semibold" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
    </View>
  );
}

/** Where character `i` of a text field sits on the screen (a copy of the field, unseen, measured). */
function caretAt(t: HTMLTextAreaElement, i: number) {
  const cs = getComputedStyle(t);
  const m = document.createElement('div');
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'borderTopWidth', 'borderLeftWidth', 'boxSizing', 'whiteSpace', 'wordWrap', 'overflowWrap'] as const)
    (m.style as unknown as Record<string, string>)[k] = cs[k];
  m.style.cssText += `;position:absolute;visibility:hidden;top:0;left:-9999px;white-space:pre-wrap;word-wrap:break-word;width:${t.clientWidth}px`;
  m.textContent = t.value.slice(0, i);
  const mark = document.createElement('span');
  mark.textContent = '​';
  m.appendChild(mark);
  document.body.appendChild(m);
  const x = mark.offsetLeft;
  const y = mark.offsetTop;
  m.remove();
  const r = t.getBoundingClientRect();
  const k = r.width / (t.offsetWidth || r.width); // the page's zoom
  return { x: r.left + (x - t.scrollLeft) * k, y: r.top + (y - t.scrollTop) * k };
}

/** A small glass label just over the word, like the phone's own edit menu (and at a right click on a computer). */
function Callout({ field, at, label, faint, onPress }: { field: Field; at: number; label: string; faint?: boolean; onPress: () => void }) {
  if (!field || typeof document === 'undefined') return null;
  const p = caretAt(field, at);
  // over the line, clear of the phone's own menu
  const top = Math.max(8, p.y - 54);
  const left = Math.min(Math.max(10, p.x - 70), window.innerWidth - 170);
  return createPortal(
    <div
      data-testid="fixword-callout"
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={onPress}
      role="button"
      aria-label={label}
      className="rkc-glass-dark"
      style={{
        position: 'fixed', top, left, zIndex: 80, height: 36, padding: '0 14px', borderRadius: 18, display: 'flex', alignItems: 'center', gap: 6,
        color: '#f2f2ee', fontSize: 14, fontWeight: 600, cursor: 'pointer', opacity: faint ? 0.65 : 1, whiteSpace: 'nowrap',
        animation: 'rkc-glass-in .2s both', WebkitTapHighlightColor: 'transparent',
      } as React.CSSProperties}
    >
      <View pointerEvents="none">
        <Icon name={'pencil-solid' as never} size={14} tone="icon-strong" emboss />
      </View>
      {label}
    </div>,
    document.body,
  );
}

type Offer = { kind: 'always'; heard: string; meant: string; at: number } | { kind: 'revert'; mark: Mark };

const LINGER_CSS = `@keyframes rkc-fix-ring{from{stroke-dashoffset:0}to{stroke-dashoffset:44}}
@keyframes rkc-fix-out{to{opacity:0;transform:translateY(6px) scale(.96)}}
@keyframes rkc-fix-new{0%{background:${TEAL}55}100%{background:transparent}}`;

/** Option 2's one pill over the mic: "Always? heard = meant" or "Revert", and the ring that runs out once you move away. */
function Linger({ offer, leaving, onAlways, onRevert, keep, inline }: { offer: Offer | null; leaving: number; onAlways: () => void; onRevert: () => void; keep: object; inline?: boolean }) {
  if (!offer) return null;
  const revert = offer.kind === 'revert';
  const label = revert ? `Revert to “${offer.mark.heard}”` : `${offer.heard} = ${offer.meant}`;
  if (inline) {
    // inside the field: no glass of its own, a faint teal tint, the words at the field's own size
    return (
      <button
        type="button"
        key={leaving}
        onMouseDown={(ev) => ev.preventDefault()}
        onClick={revert ? onRevert : onAlways}
        aria-label={revert ? label : `Always? ${label}`}
        data-testid={revert ? 'fixword-revert' : 'fixword-always'}
        style={{
          position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 5, height: revert ? 30 : 36, padding: '0 12px', borderRadius: revert ? 15 : 12, border: 0,
          background: `${TEAL}1f`, color: '#d8f7f1', font: 'inherit', fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer', maxWidth: '100%',
          animation: leaving ? `rkc-fix-out .4s ${LINGER - 400}ms both` : 'rkc-glass-in .22s both', WebkitTapHighlightColor: 'transparent',
        } as React.CSSProperties}
      >
        <style>{LINGER_CSS}</style>
        {/* Revert carries its icon; Always? sits small over "heard = meant", so the pair has the footer's narrow middle */}
        {revert ? (
          <>
            <View pointerEvents="none">
              <Icon name="reply-solid" size={13} color={TEAL} />
            </View>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
          </>
        ) : (
          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0, lineHeight: '15px' }}>
            <span style={{ color: TEAL, fontSize: 11, lineHeight: '13px' }}>Always?</span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>{label}</span>
          </span>
        )}
        {leaving ? <Ring /> : null}
      </button>
    );
  }
  return (
    <View style={{ width: 0, alignSelf: 'stretch', position: 'relative', marginLeft: -6 }}>
      <style>{LINGER_CSS}</style>
      <Pressable
        key={leaving}
        onPress={revert ? onRevert : onAlways}
        accessibilityRole="button"
        accessibilityLabel={revert ? label : `Always? ${label}`}
        testID={revert ? 'fixword-revert' : 'fixword-always'}
        className="rkc-gbtn rkc-glass-dark flex-row items-center gap-1.5 rounded-full px-3.5"
        style={{
          position: 'absolute', right: -94, bottom: 52, height: 40, whiteSpace: 'nowrap',
          animation: leaving ? `rkc-fix-out .4s ${LINGER - 400}ms both` : 'rkc-glass-in .22s both',
        } as object}
        {...keep}
      >
        <Icon name={(revert ? 'reply-solid' : 'check-solid') as never} size={15} tone="icon-strong" emboss />
        {revert ? null : (
          <Text variant="caption" weight="semibold" tone="subtle">
            Always?
          </Text>
        )}
        <Text variant="caption" weight="semibold" numberOfLines={1}>
          {label}
        </Text>
        {leaving ? <Ring /> : null}
      </Pressable>
    </View>
  );
}

/** The ring in the offer's top corner: no number, it just runs out. */
function Ring() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: -5, right: -5, width: 16, height: 16 }}>
      <svg width={16} height={16} viewBox="0 0 16 16" style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={8} cy={8} r={7} fill="rgba(20,20,22,.9)" />
        <circle cx={8} cy={8} r={7} fill="none" stroke="#f2f2ee" strokeWidth={2} strokeDasharray={44} style={{ animation: `rkc-fix-ring ${LINGER - 400}ms linear both` }} />
      </svg>
    </View>
  );
}

/**
 * The teal dotted lines under the words a rule changed: a copy of the field's text laid exactly over it, the words
 * unseen, only the lines showing (and a short glow on the words just changed). Nothing to press: a tap goes to the field.
 */
function Marks({ field, marks, draft }: { field: Field; marks: Mark[]; draft: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [, tick] = useState(0);
  // the field moves and grows: follow it while there is anything to draw
  useEffect(() => {
    if (!marks.length || !field) return;
    let raf = 0;
    let was = '';
    const loop = () => {
      const now = `${field.offsetLeft},${field.offsetTop},${field.offsetWidth},${field.offsetHeight},${field.scrollTop}`;
      if (now !== was) {
        was = now;
        tick((n) => n + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [marks.length, field]);
  useLayoutEffect(() => {
    if (box.current && field) box.current.scrollTop = field.scrollTop;
  });
  if (!field || !marks.length || !field.parentElement || typeof document === 'undefined') return null;
  const cs = getComputedStyle(field);
  const style: React.CSSProperties = {
    // a little taller than the field, so the last line's dots are not cut off
    position: 'absolute', left: field.offsetLeft, top: field.offsetTop, width: field.offsetWidth, height: field.offsetHeight + 6,
    pointerEvents: 'none', overflow: 'hidden', color: 'transparent', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', wordWrap: 'break-word',
    boxSizing: cs.boxSizing as never, fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight as never, lineHeight: cs.lineHeight,
    letterSpacing: cs.letterSpacing, padding: cs.padding, paddingBottom: `calc(${cs.paddingBottom} + 6px)`, borderStyle: 'solid', borderColor: 'transparent', borderWidth: cs.borderWidth, textAlign: cs.textAlign as never,
  };
  const parts: React.ReactNode[] = [];
  let at = 0;
  marks.forEach((m, i) => {
    if (m.start < at || m.end > draft.length) return;
    parts.push(draft.slice(at, m.start));
    parts.push(
      <span
        key={`${i}-${m.start}`}
        data-testid="fixword-mark"
        style={{
          textDecorationLine: 'underline', textDecorationStyle: 'dotted', textDecorationColor: TEAL, textDecorationThickness: 2, textUnderlineOffset: 4,
          borderRadius: 4, animation: m.fresh ? 'rkc-fix-new 1.4s ease-out both' : undefined,
        }}
      >
        {draft.slice(m.start, m.end)}
      </span>,
    );
    at = m.end;
  });
  parts.push(draft.slice(at) + '\u200b');
  return createPortal(
    <div ref={box} aria-hidden style={style}>
      <style>{LINGER_CSS}</style>
      {parts}
    </div>,
    field.parentElement,
  );
}
