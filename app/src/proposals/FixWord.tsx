/**
 * The proposal `fixword` (Guy, 2026-12-16 evening: "the ONLY thing needed is for me to be able to right click or maybe
 * just highlight a word in the normal text field and then hit an option ... that says 'fix transcriber' ... and it
 * saves a rule to replace it with something else. But there should be no new text blocks or windows or modals at all").
 *
 * The same way under all five: the misheard word is put right in the message field itself, by typing over it; the
 * pair (heard → meant) goes into the one list of Settings › Dictation. What differs is what you press:
 *  1 Fix button  (his words): a word selected, a "Fix transcriber" button beside the mic; then type it right.
 *  2 Always?     (iOS autocorrect): nothing to press first; retype a dictated word and "Always pearcore?" appears.
 *  3 Callout     (the phone's own edit menu; a right click on a computer): "Fix transcriber" just over the word.
 *  4 Teach key   (a highlighter): a word selected, the mic turns into a pencil; press it, type, press the tick.
 *  5 By itself   (a keyboard that learns your words): no button: a dictated word you retyped is learned when it is sent.
 */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, View } from 'react-native';
import { Icon, Text } from '../kit';
import { teachFix } from '../pending-pearkit/Dictate';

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
}

export function useFixWord(
  option: number,
  { field, draft, spoken, onSaved }: { field: React.RefObject<unknown>; draft: string; spoken: () => boolean; onSaved: (heard: string, meant: string) => void },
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

  useEffect(() => {
    if (!option) return;
    const read = () => {
      const t = el();
      if (!t || document.activeElement !== t) return setSel(null);
      const s: [number, number] | null = t.selectionEnd > t.selectionStart ? [t.selectionStart, t.selectionEnd] : null;
      setSel(s);
      if (s) lastSel.current = s;
    };
    // 3, on a computer: a right click on a selected word is answered by the callout, not the browser's menu
    const menu = (ev: MouseEvent) => {
      const t = el();
      if (option === 3 && t && ev.target === t && t.selectionEnd > t.selectionStart) ev.preventDefault();
    };
    document.addEventListener('selectionchange', read);
    document.addEventListener('contextmenu', menu);
    return () => {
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
      return bump((n) => n + 1);
    }
    const d = diff(a, draft);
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
  const blank: FixWordSlots = { trailing: null, mic: null, callout: null, beforeSend };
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
  if (option === 2) {
    const offer = pair && spoken() ? pair : null;
    return { ...blank, trailing: offer ? <Pill label={`Always “${offer.meant}”?`} icon="check-solid" onPress={() => save(offer)} keep={keep} testID="fixword-always" /> : null };
  }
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
