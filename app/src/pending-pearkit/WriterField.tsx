/**
 * The proposal `writer`: the second round of the writing field (Guy, 2026-12-17, after `typing`: "I like either the
 * footer bar or the panel, but both still need changes"). Four versions of each, and each option mixes one version of
 * every piece he named, so he can pick piece by piece ("I like the footer and maybe the cursor, but then not the button
 * design"):
 *
 *  - the layout: 1-4 a footer under the words (its middle holds the "Always?" of a misheard word), 5-8 a panel of
 *    buttons in a column at the field's right (each puts the "Always?" somewhere else, since a column has no middle);
 *  - the buttons: bare icons inside the field, no glass of their own, no second bar ("we're beginning to add too many
 *    layers"); Back is now ⌄, which puts the keyboard down so the conversation can be read;
 *  - the mic: no ring round it; listening, it turns red and breathes a little;
 *  - the cursor while dictating: a small live wave walks in front of the words as they come in; on stop it spins away
 *    and is the cursor again;
 *  - the scroll: every option grows a line at a time up to half the visible screen, then scrolls; the edge always cuts
 *    through half a line, and the words fade out at the top and the bottom where there is more to see.
 *
 * Drawn on the page (the dev page is a web page) like TypingField; the pick is built in PearKit's Composer.
 *
 * Option 4 is the pick, made again from Guy's notes of 2026-12-17 ("I think the closest thing is number four, except for
 * the separation, the spacing, and where that bottom bar stops ... and the size of the add media button"):
 *  - the buttons never move: the footer is there at rest too, and the words always run the field's whole width;
 *  - more room between the buttons, the add button as tall as the mic and as bright, and twice as wide (it is a wide icon);
 *  - the words go behind the footer: a short fade, then the plain glass the buttons sit on, always there; the last line
 *    sits just above it, and only words scrolled down pass under it;
 *  - a grab bar on the top: drag the field taller (up to the top of the screen) or shorter; a double tap gives it back
 *    its own height;
 *  - a drag on the words always scrolls the words, never the page, with the keyboard up or down;
 *  - the field lies over the conversation, which runs on behind its rounded corners (ConversationPane).
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AddFanIcon, AddStack, Icon, ResizeHandle, type standardAddItems } from '../kit';
import { GLASS_EASE, GLASS_GEL } from './glass';
import { setTyping } from '../proposals/TypingField';
import { caretShift } from './writerCaret';

type AddItem = ReturnType<typeof standardAddItems>[number];

const LINE = 21;
const FONT = 16;
const RED = '#FF453A';
const GREEN = 'rgb(var(--pk-primary, 129 199 92))';

/** What each option is made of: the layout, then one version of each piece. */
interface Look {
  shape: 'footer' | 'panel';
  layout: 1 | 2 | 3 | 4;
  buttons: 1 | 2 | 3 | 4;
  mic: 1 | 2 | 3 | 4;
  wave: 1 | 2 | 3 | 4;
  fade: 1 | 2 | 3 | 4;
}
export const WRITER_LOOKS: Record<number, Look> = {
  1: { shape: 'footer', layout: 1, buttons: 1, mic: 1, wave: 1, fade: 1 },
  2: { shape: 'footer', layout: 2, buttons: 2, mic: 2, wave: 2, fade: 2 },
  3: { shape: 'footer', layout: 3, buttons: 3, mic: 3, wave: 3, fade: 4 },
  4: { shape: 'footer', layout: 4, buttons: 4, mic: 4, wave: 1, fade: 3 },
  5: { shape: 'panel', layout: 1, buttons: 3, mic: 2, wave: 4, fade: 2 },
  6: { shape: 'panel', layout: 2, buttons: 2, mic: 3, wave: 1, fade: 3 },
  7: { shape: 'panel', layout: 3, buttons: 1, mic: 4, wave: 2, fade: 4 },
  8: { shape: 'panel', layout: 4, buttons: 4, mic: 1, wave: 3, fade: 1 },
};
/** The names of the pieces, for the proposal's words. */
export const PIECES = {
  buttons: { 1: 'Bare icons, Send a green dot', 2: 'All icons, Send a green arrow', 3: 'Small icons with hairlines', 4: 'Big embossed icons, Send a green tile' },
  mic: { 1: 'Breathes', 2: 'Moves with your voice', 3: 'A red glow that breathes', 4: 'Fills with your voice' },
  wave: { 1: 'Bars', 2: 'A scope line', 3: 'The cursor stretches', 4: 'Three dots' },
  fade: { 1: 'Fade out', 2: 'Inner shadow', 3: 'A long soft fade', 4: 'Blur' },
} as const;

/** 4, the pick: the footer's height, the grab bar's strip, the fade above the footer, the room between buttons, the add icon. */
const TIDY_FOOT = 48;
const TIDY_TOP = 14;
const TIDY_FADE = 14;
const TIDY_GAP = 18;
const TIDY_ADD = 36;
/** How far in front of the last word the wave sits (Guy: "a little bit further ahead of the text"). */
const WAVE_AHEAD = 9;

/** The buttons: the icon's size, the press area, and how Send looks. */
const BTN = {
  1: { icon: 22, box: 38, send: 'dot', sendSize: 32, lines: false },
  2: { icon: 22, box: 38, send: 'arrow', sendSize: 32, lines: false },
  3: { icon: 20, box: 36, send: 'dot', sendSize: 30, lines: true },
  4: { icon: 25, box: 40, send: 'tile', sendSize: 34, lines: false },
} as const;

export interface WriterFieldProps {
  option: number;
  value: string;
  onChangeText: (t: string) => void;
  onSend: () => void;
  sending?: boolean;
  sendable?: boolean;
  disabled?: boolean;
  placeholder: string;
  replyTo?: { name: string; text: string } | null;
  onCancelReply?: () => void;
  addItems: AddItem[];
  addDisabled?: boolean;
  /** The mic's state (Dictate.tsx's useSpeak). */
  talk?: { listening: boolean; level: number; toggle: () => void };
  /** The "Always?" of a misheard word (FixWord.tsx, option 2): the chip, where in the text it is about, the marks. */
  fix?: { chip: React.ReactNode; at: number | null; marks: React.ReactNode };
  inputRef: React.MutableRefObject<unknown>;
}

/** The voice's level, spread out: quiet is nearly flat, speaking is big (Guy: "a lot of contrast"). */
const loud = (level: number) => Math.min(1, Math.max(0, (level - 0.07) / 0.5)) ** 0.75;

/** The half of the visible screen the words may take (the keyboard's space left out). */
function useHalfScreen() {
  const read = () => (typeof window === 'undefined' ? 800 : (window.visualViewport?.height ?? window.innerHeight)) * 0.5;
  const [h, setH] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    const on = () => setH(read());
    vv?.addEventListener('resize', on);
    window.addEventListener('resize', on);
    return () => {
      vv?.removeEventListener('resize', on);
      window.removeEventListener('resize', on);
    };
  }, []);
  return h;
}

/** Where character `i` of the field is, inside the field (its own scroll taken off). */
function spot(t: HTMLTextAreaElement, i: number, text = t.value) {
  const cs = getComputedStyle(t);
  const m = document.createElement('div');
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'boxSizing', 'whiteSpace', 'wordWrap', 'overflowWrap'] as const)
    (m.style as unknown as Record<string, string>)[k] = cs[k];
  m.style.cssText += `;position:absolute;visibility:hidden;top:0;left:-9999px;white-space:pre-wrap;word-wrap:break-word;width:${t.clientWidth}px`;
  m.textContent = text.slice(0, i);
  const mark = document.createElement('span');
  mark.textContent = '​';
  m.appendChild(mark);
  document.body.appendChild(m);
  const out = { x: mark.offsetLeft, y: mark.offsetTop - t.scrollTop, w: t.clientWidth };
  m.remove();
  return out;
}

export function WriterField(p: WriterFieldProps) {
  const look = WRITER_LOOKS[p.option] ?? WRITER_LOOKS[1];
  const b = BTN[look.buttons];
  const { value, onChangeText, placeholder, disabled } = p;
  const listening = !!p.talk?.listening;
  const [focused, setFocused] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const active = focused || addOpen;
  useEffect(() => setTyping(active), [active]);
  useEffect(() => () => setTyping(false), []);

  // Words that come in by voice are written in, a few letters a frame, not dropped in all at once (Guy, 2026-12-17:
  // "the text should write in smoothly"). Only while listening, and only when the new words follow the old ones.
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  useEffect(() => {
    if (!listening || !value.startsWith(shownRef.current)) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    let f = 0;
    const step = () => {
      const have = shownRef.current;
      if (have.length >= value.length) return;
      const left = value.length - have.length;
      const next = value.slice(0, have.length + Math.max(1, Math.ceil(left / 10)));
      shownRef.current = next;
      setShown(next);
      f = requestAnimationFrame(step);
    };
    f = requestAnimationFrame(step);
    return () => cancelAnimationFrame(f);
  }, [value, listening]);
  const text = listening ? shown : value;

  // the wave in front of the words: there while listening, and for its spin away after
  const [waveOut, setWaveOut] = useState(false);
  const was = useRef(listening);
  useEffect(() => {
    if (was.current && !listening) {
      setWaveOut(true);
      const t = setTimeout(() => setWaveOut(false), 560);
      was.current = listening;
      return () => clearTimeout(t);
    }
    was.current = listening;
  }, [listening]);
  const waving = listening || waveOut;

  // ---- the height: a line at a time, up to half the visible screen, cut through half a line, then it scrolls ----
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const half = useHalfScreen();
  // 4, the pick: the footer always there, the words going behind it, the grab bar on top
  const tidy = look.shape === 'footer' && look.layout === 4;
  const footerH = tidy ? TIDY_FOOT : look.shape === 'footer' && active ? b.box + 4 : 0;
  const floating = look.shape === 'footer' && ((look.layout === 2 && active) || tidy); // the footer over the words' last part
  const ghost = look.shape === 'panel' && look.layout === 4 && !!p.fix?.chip && !listening;
  const padTop = tidy ? TIDY_TOP : 0;
  const padBottom = (floating ? footerH : 0) + (tidy ? TIDY_FADE : 0) + (ghost ? LINE + 10 : 0);
  const room = tidy
    ? Math.max(1.5 * LINE, (Math.floor((half - 24 - footerH - TIDY_FADE - TIDY_TOP) / LINE) + 0.5) * LINE) + padTop + padBottom
    : Math.max(3.5 * LINE, (Math.floor((half - 24 - (floating ? 0 : footerH)) / LINE) + 0.5) * LINE) + padBottom;
  // the height the grab bar was dragged to (null: the field's own height, a line at a time)
  const [userH, setUserH] = useState<number | null>(null);
  const dragFrom = useRef(0);
  const tallest = () => (window.visualViewport?.height ?? window.innerHeight) - 110;
  const shortest = padTop + LINE + padBottom;
  const colH = 4 * b.box + 3 * 4; // the panel's column
  const minH = look.shape === 'panel' && active ? colH - 16 : LINE;
  const [h, setH] = useState(LINE);
  const [edge, setEdge] = useState({ top: false, bottom: false });
  const readEdge = () => {
    const el = ta.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setEdge((e) => (e.top === top && e.bottom === bottom ? e : { top, bottom }));
  };
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    // measured at no height, then the height React set put back (React will not set it again if it does not change)
    const keep = el.scrollTop;
    const was = el.style.height;
    const tr = el.style.transition;
    el.style.transition = 'none';
    el.style.height = '0px';
    const content = el.scrollHeight;
    el.style.height = was;
    void el.offsetHeight;
    el.style.transition = tr;
    el.scrollTop = keep;
    setH(tidy && userH != null ? Math.max(shortest, Math.min(userH, tallest())) : Math.max(minH, Math.min(content, room)));
  }, [value, shown, room, minH, active, p.option, padBottom, userH]);
  useEffect(() => setUserH(null), [p.option]);
  // while words come in by voice, the field follows them down
  useLayoutEffect(() => {
    const el = ta.current;
    if (el && listening) {
      el.scrollTop = el.scrollHeight;
      // the wave is the cursor at the end of the words: the real one waits there too
      if (document.activeElement === el && el.selectionStart !== el.value.length) el.setSelectionRange(el.value.length, el.value.length);
    }
    readEdge();
  });

  // The line being written stays in sight: wholly over the buttons and the fade, the words moving up a line as one is
  // added or wraps (Guy, 2026-12-24). A browser brings the cursor only to the edge of the box, which is behind the
  // buttons. Never from a scroll: what the person scrolls away stays where they put it, until they write again.
  const keepCaret = () => {
    const el = ta.current;
    if (!el || listening || document.activeElement !== el || el.selectionStart !== el.selectionEnd) return;
    const by = caretShift({ y: spot(el, el.selectionEnd).y, line: LINE, height: el.clientHeight, top: padTop, bottom: padBottom });
    if (by) el.scrollTop += by;
  };
  const keepCaretRef = useRef(keepCaret);
  keepCaretRef.current = keepCaret;
  useLayoutEffect(() => {
    keepCaret();
    // some browsers bring the cursor to the edge after this, or a frame later
    const f = requestAnimationFrame(() => keepCaretRef.current());
    return () => cancelAnimationFrame(f);
  }, [text, h, padBottom]);

  // A drag that starts on the field moves the words, never the page behind (Guy: "if I'm scrolling or moving in this
  // text field, it should just be moving the text, whether the cursor's active or whatever"). Where the words cannot go
  // any further, the drag is stopped instead of handed on to the page.
  const box = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let y0 = 0;
    const start = (e: TouchEvent) => (y0 = e.touches[0]?.clientY ?? 0);
    const move = (e: TouchEvent) => {
      const t = ta.current;
      if (!t || e.touches.length !== 1) return;
      const dy = (e.touches[0]?.clientY ?? 0) - y0;
      const max = t.scrollHeight - t.clientHeight;
      const onWords = t.contains(e.target as Node);
      if (!onWords || max <= 1 || (dy > 0 && t.scrollTop <= 0) || (dy < 0 && t.scrollTop >= max - 1)) {
        if (e.cancelable) e.preventDefault();
      }
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
    };
  }, []);

  const can = (!!value.trim() || !!p.sendable) && !p.sending && !disabled;
  const send = () => {
    if (can) p.onSend();
  };
  const keep = { onMouseDown: (e: React.MouseEvent) => e.preventDefault() };

  // ---- the pieces ----
  const bare = (label: string, testID: string, onPress: () => void, child: React.ReactNode) => (
    <button type="button" aria-label={label} data-testid={testID} className="rkc-bare" onClick={onPress} {...keep} style={{ width: b.box, height: b.box }}>
      {child}
    </button>
  );
  const down = bare('Put the keyboard down', 'writer-down', () => ta.current?.blur(), <span style={{ display: 'flex', opacity: tidy && !focused ? 0.3 : 1, transition: 'opacity .2s' }}><Icon name={'chevron-down' as never} size={b.icon + 2} tone="icon-strong" emboss={look.buttons === 4} /></span>);
  // the add button: a tap opens it at once and the field stays the one being written in (the keyboard is not taken away)
  const hadFocus = useRef(false);
  const onAddOpen = (o: boolean) => {
    if (o) hadFocus.current = document.activeElement === ta.current;
    else if (hadFocus.current) ta.current?.focus();
    setAddOpen(o);
  };
  const addW = tidy ? Math.round(TIDY_ADD * 1.5) : b.box;
  const add = (
    <div
      style={{ width: addW, height: b.box, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none', ...(tidy ? { overflow: 'visible' } : {}) }}
      data-testid="writer-add"
      onMouseDownCapture={(e) => e.preventDefault()}
    >
      <AddStack
        size="sm"
        icon={<AddFanIcon size={tidy ? TIDY_ADD : b.icon + 1} tone={tidy ? 'icon-strong' : undefined} />}
        accessibilityLabel="Add to the message"
        disabled={p.addDisabled}
        items={p.addItems}
        onOpenChange={onAddOpen}
        style={tidy ? ({ width: addW, height: b.box, alignItems: 'center', justifyContent: 'center' } as never) : undefined}
      />
    </div>
  );
  const mic = bare(listening ? 'Stop listening' : 'Talk', 'writer-mic', () => p.talk?.toggle(), <Mic variant={look.mic} listening={listening} level={p.talk?.level ?? 0} size={b.icon} emboss={look.buttons === 4} />);
  const sendBtn =
    b.send === 'arrow' ? (
      bare(p.sending ? 'Sending' : 'Send', 'writer-send', send, <Icon name={'arrow-up-solid' as never} size={b.icon + 2} color={can ? GREEN : undefined} tone={can ? undefined : 'subtle'} />)
    ) : (
      <button type="button" aria-label={p.sending ? 'Sending' : 'Send'} data-testid="writer-send" className="rkc-bare" onClick={send} {...keep} disabled={!can} style={{ width: b.box, height: b.box }}>
        <span
          style={{
            width: b.sendSize, height: b.sendSize, borderRadius: b.send === 'tile' ? 11 : b.sendSize / 2, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: can ? GREEN : 'rgba(255,255,255,.07)', transition: 'background .2s',
            boxShadow: b.send === 'tile' && can ? 'inset 0 1px 0 rgba(255,255,255,.35), 0 2px 6px rgba(0,0,0,.35)' : undefined,
          }}
        >
          <Icon name="arrow-up" size={b.send === 'tile' ? 19 : 17} tone={can ? 'primary-foreground' : 'subtle'} />
        </span>
      </button>
    );
  const line = <span aria-hidden style={{ width: 1, height: 18, background: 'rgba(255,255,255,.12)', flex: 'none' }} />;
  const row = (items: React.ReactNode[]) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: b.lines ? 2 : 0 }}>
      {items.map((x, i) => (
        <React.Fragment key={i}>
          {i && b.lines ? line : null}
          {x}
        </React.Fragment>
      ))}
    </div>
  );
  const tools = row([add, mic, sendBtn]);
  const pop = (i: number): React.CSSProperties => ({ animation: `rkc-wr-pop .36s ${GLASS_GEL} ${0.04 * i}s both` });

  // the fix's chip (FixWord option 2) and where it is about
  const chip = p.fix?.chip ?? null;
  const [chipPos, setChipPos] = useState<{ x: number; y: number; w: number } | null>(null);
  const [endPos, setEndPos] = useState<{ x: number; y: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    const at = p.fix?.at;
    const wantChip = chip && look.shape === 'panel' && look.layout === 2 && at != null;
    const next = wantChip ? spot(el, Math.min(at!, value.length)) : null;
    setChipPos((o) => (JSON.stringify(o) === JSON.stringify(next) ? o : next));
    // the wave waits where the words will end, and the words write in up to it: it is always ahead of them
    const e = waving || ghost ? spot(el, value.length, value) : null;
    setEndPos((o) => (JSON.stringify(o) === JSON.stringify(e) ? o : e));
  });

  // ---- the words, with their fade ----
  const F = look.fade === 3 ? Math.round(LINE * 1.6) : 20;
  const topF = edge.top ? F : 0;
  const botF = floating ? footerH + 14 : edge.bottom ? F : 0;
  const soft = look.fade === 3 ? 'rgba(0,0,0,.4)' : 'rgba(0,0,0,0)';
  // 4: always there, never appearing: the words fade in under the grab bar, and fade out just above the buttons' glass
  const tidyMask = `linear-gradient(to bottom, transparent 2px, #000 ${TIDY_TOP + 4}px, #000 calc(100% - ${footerH + TIDY_FADE}px), rgba(0,0,0,.35) calc(100% - ${footerH + 5}px), transparent calc(100% - ${footerH}px))`;
  const mask = tidy
    ? tidyMask
    : look.fade === 1 || look.fade === 3
      ? `linear-gradient(to bottom, transparent 0, ${topF ? soft : '#000'} ${topF * 0.45}px, #000 ${topF}px, #000 calc(100% - ${botF}px), ${botF ? soft : '#000'} calc(100% - ${botF * 0.45}px), ${botF ? 'transparent' : '#000'} 100%)`
      : undefined;
  const words = (
    <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <div style={{ position: 'relative', WebkitMaskImage: mask, maskImage: mask } as React.CSSProperties}>
        <textarea
          ref={(el) => {
            ta.current = el;
            p.inputRef.current = el;
          }}
          value={text}
          onChange={(e) => {
            shownRef.current = e.target.value;
            onChangeText(e.target.value);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onScroll={readEdge}
          onSelect={keepCaret}
          onTransitionEnd={(e) => {
            if (e.propertyName === 'height') keepCaret();
          }}
          placeholder={listening ? '' : placeholder}
          aria-label={placeholder}
          disabled={disabled}
          rows={1}
          data-testid="writer-field"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) {
              e.preventDefault();
              send();
            }
          }}
          style={{
            display: 'block', width: '100%', boxSizing: 'border-box', resize: 'none', border: 0, outline: 'none', background: 'transparent',
            color: 'var(--color-foreground, #f2f2ee)', font: 'inherit', fontSize: FONT, lineHeight: `${LINE}px`, fontWeight: 500,
            height: h, overflowY: 'auto', scrollbarWidth: 'none', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch',
            padding: `${padTop}px ${look.shape === 'footer' && look.layout === 3 && active ? b.box : 0}px ${padBottom}px 0`, margin: 0,
            caretColor: waving ? 'transparent' : undefined, transition: `height .26s ${GLASS_EASE}`,
          } as React.CSSProperties}
        />
      </div>
      {/* 2 inner shadow, 4 blur: laid over the words' edges */}
      {!tidy && (look.fade === 2 || look.fade === 4) ? (
        <>
          <Edge at="top" size={topF ? F + 4 : 0} blur={look.fade === 4} />
          <Edge at="bottom" size={botF ? botF + 4 : 0} blur={look.fade === 4} />
        </>
      ) : null}
      {waving && endPos ? (
        // at the end of the words (kept inside the field's width at the end of a full line)
        <Wave variant={look.wave} level={p.talk?.level ?? 0} out={!listening} x={Math.min(endPos.x + WAVE_AHEAD, endPos.w - 30)} y={endPos.y} />
      ) : null}
      {ghost && endPos ? (
        // 8: the chip is the next line of the text, like a suggestion written after it
        <div style={{ position: 'absolute', left: endPos.x + 180 < endPos.w ? endPos.x + 6 : 0, top: (endPos.x + 180 < endPos.w ? endPos.y : endPos.y + LINE) - 4, zIndex: 3 }}>{chip}</div>
      ) : null}
      {p.fix?.marks}
    </div>
  );

  const reply = p.replyTo ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 6px 6px' }}>
      <div style={{ flex: 1, minWidth: 0, borderLeft: '2px solid rgba(129,199,92,.6)', paddingLeft: 8, fontSize: 12, lineHeight: '16px' }}>
        <div style={{ fontWeight: 600, color: 'var(--color-primary-text, #9fd67a)' }}>Replying to {p.replyTo.name}</div>
        <div style={{ opacity: 0.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.replyTo.text}</div>
      </div>
      {p.onCancelReply ? bare('Cancel the reply', 'writer-reply-cancel', p.onCancelReply, <Icon name={'x-solid' as never} size={12} tone="subtle" />) : null}
    </div>
  ) : null;

  // the chip's place when it has none of its own: just over the field (at rest; and option 7 always)
  const chipOver = chip && !listening && (!active || (look.shape === 'panel' && look.layout === 3));
  // 6: over the field too, but just over the word it is about, pointing down at it
  const atWord = chip && !listening && active && look.shape === 'panel' && look.layout === 2 && chipPos;
  const inMiddle = chip && !listening && active && look.shape === 'footer';
  const status = look.shape === 'footer' && look.layout === 4 && active && !inMiddle ? (
    <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.45, whiteSpace: 'nowrap' }} data-testid="writer-status">
      {listening ? 'Listening…' : value.trim() ? `${value.trim().split(/\s+/).length} words` : ''}
    </span>
  ) : null;
  const middle = <div key="m" style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: look.layout === 4 ? 'flex-start' : 'center', padding: tidy ? '0 6px 0 8px' : '0 4px' }}>{inMiddle ? chip : status}</div>;

  // One tree for rest and writing, so the field is never made again (it would lose the keyboard): the words always in
  // the same place, what is around them shown or not.
  const footer = look.shape === 'footer' && (active || tidy);
  const panel = look.shape === 'panel' && active;
  const foot = !footer
    ? null
    : look.layout === 3
      ? [<div key="a" style={pop(0)}>{add}</div>, middle, <div key="t" style={pop(1)}>{row([mic, sendBtn])}</div>]
      : tidy
        ? [<div key="d" style={{ width: b.box, display: 'flex', justifyContent: 'center' }}>{down}</div>, middle, <div key="t" style={{ display: 'flex', alignItems: 'center', gap: TIDY_GAP }}>{add}{mic}{sendBtn}</div>]
        : [<div key="d" style={pop(0)}>{down}</div>, middle, <div key="t" style={pop(1)}>{tools}</div>];
  const col = !panel
    ? null
    : look.layout === 2
      ? [down, null, mic, sendBtn]
      : look.layout === 3
        ? [null, down, add, mic, sendBtn]
        : [down, null, add, mic, sendBtn];
  const grab = tidy ? (
    <div
      data-testid="writer-grab"
      onMouseDownCapture={(e) => e.preventDefault()}
      style={{ position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)', width: 140, zIndex: 3 }}
    >
      <ResizeHandle
        orientation="horizontal"
        thickness={TIDY_TOP + 6}
        barLength={36}
        accessibilityLabel="Make the field taller or shorter"
        onResizeStart={() => (dragFrom.current = ta.current?.offsetHeight ?? h)}
        onResize={(d) => setUserH(Math.max(shortest, Math.min(dragFrom.current - d, tallest())))}
        onReset={() => setUserH(null)}
        onStep={(dir) => setUserH(Math.max(shortest, Math.min((userH ?? h) - dir * LINE, tallest())))}
      />
    </div>
  ) : null;
  const body = (
    <div style={{ position: 'relative' }}>
      {grab}
      {footer && look.layout === 3 ? <div style={{ position: 'absolute', top: 0, right: 0, zIndex: 2, ...pop(0) }}>{down}</div> : null}
      {panel && look.layout === 1 && chip && !listening ? <div style={{ padding: '8px 10px 0', animation: `rkc-wr-strip .3s ${GLASS_EASE} both` }}>{chip}</div> : null}
      <div style={{ display: 'flex', alignItems: panel ? 'stretch' : 'flex-end', gap: 2 }}>
        <div
          style={{
            flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
            padding: tidy ? '0 12px 0 14px' : footer ? `8px 10px ${floating ? 0 : 2}px 10px` : panel ? '10px 4px 10px 10px' : `${(b.box - LINE) / 2}px 0 ${(b.box - LINE) / 2}px 10px`,
          }}
        >
          {words}
          {panel && look.layout === 2 ? <div style={{ marginTop: 2, marginLeft: -8, ...pop(1) }}>{add}</div> : null}
        </div>
        {!active && !tidy ? tools : null}
        {panel ? (
          <div data-testid="writer-column" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '4px 2px 4px 0', minHeight: colH }}>
            {col!.map((x, i) => (x ? <div key={i} style={pop(col!.length - i)}>{x}</div> : <div key={i} style={{ flex: 1 }} />))}
          </div>
        ) : null}
      </div>
      {footer ? (
        <div
          data-testid="writer-footer"
          style={{
            display: 'flex', alignItems: 'center', height: footerH, ...(floating ? { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 2 } : {}),
            // over the words: a tap between the buttons reaches the field below (the buttons and the chip take their own)
            ...(floating ? { pointerEvents: 'none' } : {}),
            // the same room at both ends: the keyboard-down button stands as far in from the left edge as Send from the
            // right (Guy, 2026-12-20: "this down arrow button needs to be set in a little bit closer, like to the inside")
            ...(tidy ? { padding: '0 8px 4px 8px' } : {}),
          }}
        >
          {foot}
        </div>
      ) : null}
    </div>
  );

  return (
    <div data-testid={`writer-${p.option}`} style={{ position: 'relative', margin: active || tidy ? '0 -8px' : 0, transition: `margin .4s ${GLASS_EASE}` }}>
      <style>{WRITER_CSS}</style>
      {reply}
      {chipOver ? <div className="rkc-glass-dark" style={{ position: 'absolute', right: 6, bottom: '100%', marginBottom: 6, zIndex: 4, borderRadius: 15 }}>{chip}</div> : null}
      {atWord ? (
        <div className="rkc-glass-dark" style={{ position: 'absolute', left: Math.max(0, Math.min(chipPos.x - 70, chipPos.w - 200)), bottom: '100%', marginBottom: 8, zIndex: 4, borderRadius: 15 }}>
          {chip}
          <span aria-hidden style={{ position: 'absolute', left: Math.min(Math.max(14, chipPos.x - Math.max(0, Math.min(chipPos.x - 70, chipPos.w - 200)) + 2), 186), top: '100%', width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderTop: '6px solid rgba(45,212,191,.35)' }} />
        </div>
      ) : null}
      <div ref={box} className={tidy ? 'rkc-field-glass rkc-writer-glass' : 'rkc-field-glass'} style={{ position: 'relative', borderRadius: active || tidy ? 24 : 22, transition: `border-radius .4s ${GLASS_EASE}` }}>
        {body}
      </div>
    </div>
  );
}

/** 2 an inner shadow, 4 a blur: the words go under it at that edge. */
function Edge({ at, size, blur }: { at: 'top' | 'bottom'; size: number; blur: boolean }) {
  const dir = at === 'top' ? 'to bottom' : 'to top';
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute', left: -10, right: -10, [at]: 0, height: size, pointerEvents: 'none', zIndex: 1, opacity: size ? 1 : 0, transition: 'opacity .2s',
        ...(blur
          ? {
              WebkitBackdropFilter: 'blur(3.5px)', backdropFilter: 'blur(3.5px)',
              WebkitMaskImage: `linear-gradient(${dir}, #000 30%, transparent)`, maskImage: `linear-gradient(${dir}, #000 30%, transparent)`,
              background: `linear-gradient(${dir}, rgba(12,13,12,.55), transparent)`,
            }
          : { background: `linear-gradient(${dir}, rgba(0,0,0,.62), rgba(0,0,0,.25) 45%, transparent)`, borderRadius: at === 'top' ? '12px 12px 0 0' : '0 0 12px 12px' }),
      } as React.CSSProperties}
    />
  );
}

/** The mic: red while listening, and alive in one of four ways; never a ring round it. */
function Mic({ variant, listening, level, size, emboss }: { variant: number; listening: boolean; level: number; size: number; emboss: boolean }) {
  const v = loud(level);
  if (!listening) return <Icon name={'mic-solid' as never} size={size} tone="icon-strong" emboss={emboss} />;
  if (variant === 4) {
    // fills with the voice, from the bottom of its head, and breathes slowly
    const top = 2 + 13 * (1 - Math.max(0.12, v));
    return (
      <span style={{ display: 'flex', animation: 'rkc-mic-breathe 2.2s ease-in-out infinite' }}>
        <svg width={size + 2} height={size + 2} viewBox="0 0 24 24">
          <defs>
            <clipPath id="rkc-mic-head">
              <rect x={7.5} y={2} width={9} height={13.5} rx={4.5} />
            </clipPath>
          </defs>
          <rect x={7.5} y={2} width={9} height={13.5} rx={4.5} fill="rgba(255,69,58,.32)" />
          <rect x={0} y={top} width={24} height={24} fill={RED} clipPath="url(#rkc-mic-head)" style={{ transition: 'y 80ms linear' }} />
          <path d="M5 11.5a7 7 0 0 0 14 0" fill="none" stroke={RED} strokeWidth={2.4} strokeLinecap="round" />
          <rect x={10.8} y={18.2} width={2.4} height={3.6} rx={1.2} fill={RED} />
        </svg>
      </span>
    );
  }
  const style: React.CSSProperties =
    variant === 1
      ? { animation: 'rkc-mic-breathe 1.9s ease-in-out infinite' }
      : variant === 2
        ? { transform: `scale(${1 + 0.06 + v * 0.2})`, transition: 'transform 90ms linear' }
        : { animation: 'rkc-mic-breathe 2.1s ease-in-out infinite, rkc-mic-glow 2.1s ease-in-out infinite' };
  return (
    <span style={{ display: 'flex', ...style }}>
      <Icon name={'mic-solid' as never} size={size} color={RED} />
    </span>
  );
}

/** The live wave that stands in for the cursor while words come in by voice, then spins away into the cursor. */
function Wave({ variant, level, out, x, y }: { variant: number; level: number; out: boolean; x: number; y: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (out) return;
    let f = 0;
    const loop = () => {
      tick((n) => (n + 1) % 1e6);
      f = requestAnimationFrame(loop);
    };
    f = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(f);
  }, [out]);
  // The voice's level, eased: it rises quickly and falls slowly, to silence in about half a second (Guy: "it shouldn't
  // just jump straight from like max to nothing ... drop to silence in maybe half a second"), so it reads as a live wave.
  const t = performance.now() / 1000;
  const eased = useRef({ v: 0, at: t });
  {
    const e = eased.current;
    const dt = Math.min(0.1, Math.max(0, t - e.at));
    const target = loud(level);
    const tau = target > e.v ? 0.07 : 0.16;
    e.v += (target - e.v) * (1 - Math.exp(-dt / tau));
    e.at = t;
  }
  const v = eased.current.v;
  const fg = (a: number) => `rgba(242,242,238,${a})`;
  let inner: React.ReactNode;
  let w = 24;
  if (variant === 1) {
    // five bars, each swaying slowly on its own around the voice's level: fluid, never a flicker
    const shape = [0.5, 0.85, 1, 0.8, 0.55];
    w = shape.length * 5;
    inner = shape.map((s, i) => (
      <span key={i} style={{ width: 3, borderRadius: 2, height: 3 + v * 24 * s * (0.72 + 0.28 * Math.sin(t * (2.6 + i * 0.7) + i * 1.3)), background: fg(0.4 + 0.6 * v) }} />
    ));
  } else if (variant === 2) {
    w = 30;
    const amp = 0.6 + v * 9;
    const pts = Array.from({ length: 31 }, (_, i) => `${i},${12 + Math.sin(i * 0.55 - t * 14) * amp * Math.sin((Math.PI * i) / 30)}`).join(' ');
    inner = (
      <svg width={30} height={24} viewBox="0 0 30 24" style={{ overflow: 'visible' }}>
        <polyline points={pts} fill="none" stroke={GREEN} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" opacity={0.45 + 0.55 * v} />
      </svg>
    );
  } else if (variant === 3) {
    w = 14;
    const side = v * 16 * (0.75 + 0.25 * Math.sin(t * 11));
    inner = (
      <>
        <span style={{ width: 2.5, borderRadius: 2, height: side, background: fg(0.85), opacity: Math.min(1, v * 2) }} />
        <span style={{ width: 3, borderRadius: 2, height: LINE * (0.85 + v * 0.55), background: v > 0.05 ? fg(1) : fg(0.35 + 0.4 * Math.abs(Math.sin(t * 3))) }} />
        <span style={{ width: 2.5, borderRadius: 2, height: side * 0.8, background: fg(0.85), opacity: Math.min(1, v * 2) }} />
      </>
    );
  } else {
    w = 22;
    inner = [0, 1, 2].map((i) => {
      const s = 4 + 3.5 * v;
      return <span key={i} style={{ width: s, height: s, borderRadius: s, background: fg(0.35 + 0.65 * v), transform: `translateY(${-v * 8 * Math.abs(Math.sin(t * 9 + i * 1.1))}px)` }} />;
    });
  }
  return (
    <div
      aria-hidden
      data-testid="writer-wave"
      style={{
        position: 'absolute', left: x + 1, top: y + LINE / 2 - 12, height: 24, width: w,
        // it glides after the words instead of jumping with each one
        transition: `left .26s ${GLASS_EASE}, top .26s ${GLASS_EASE}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2,
        pointerEvents: 'none', zIndex: 2, transformOrigin: '2px 12px',
        animation: out ? `rkc-wv-out${variant} .55s ${GLASS_EASE} both` : `rkc-wv-in .35s ${GLASS_GEL} both`,
      }}
    >
      {inner}
    </div>
  );
}

const WRITER_CSS = `
.rkc-bare{border:0;padding:0;background:transparent;display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none;
  -webkit-tap-highlight-color:transparent;border-radius:999px;transition:transform .15s,opacity .15s,background .15s}
.rkc-bare:active{transform:scale(.86);opacity:.75}
.rkc-bare:disabled{cursor:default}
[data-testid="writer-footer"] button,[data-testid="writer-footer"] [role="button"],[data-testid="writer-add"]{pointer-events:auto}
html .rkc-field-glass.rkc-writer-glass{background-color:rgba(9,10,9,.88)!important}
@keyframes rkc-wr-pop{from{opacity:0;transform:translateY(8px) scale(.7)}to{opacity:1;transform:none}}
@keyframes rkc-wr-strip{from{opacity:0;max-height:0}to{opacity:1;max-height:48px}}
@keyframes rkc-mic-breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.1)}}
@keyframes rkc-mic-glow{0%,100%{filter:drop-shadow(0 0 1px rgba(255,69,58,.3))}50%{filter:drop-shadow(0 0 7px rgba(255,69,58,.95))}}
@keyframes rkc-wv-in{from{opacity:0;transform:scale(.15,1) rotate(-120deg)}to{opacity:1;transform:none}}
@keyframes rkc-wv-out1{0%{transform:none;opacity:1}55%{transform:rotate(220deg) scale(.5)}100%{transform:rotate(360deg) scale(.12,1);opacity:0}}
@keyframes rkc-wv-out2{0%{transform:none;opacity:1}45%{transform:scaleY(.08)}100%{transform:rotate(90deg) scale(.7,.08);opacity:0}}
@keyframes rkc-wv-out3{0%{transform:none;opacity:1}70%{transform:scale(.45,1);opacity:1}100%{transform:scale(.3,1);opacity:0}}
@keyframes rkc-wv-out4{0%{transform:none;opacity:1}60%{transform:rotate(300deg) scale(.6)}100%{transform:rotate(540deg) scale(.15);opacity:0}}
`;
