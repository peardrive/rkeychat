/**
 * The proposal `typing` (Guy's phone note 2026-12-16T23-06-51): while you write, the field takes the whole width and
 * the dock steps aside; the add button, the mic and Send (and a way back) go with the field. Five ways of doing it,
 * each animated from the field as it is at rest (the field, the add button inside its right end at the mic's size, the
 * mic, Send) into its writing shape.
 *
 *  1 Footer bar  (Guy's description, Claude Code's prompt box): one glass box; the words on top, a footer under them.
 *  2 Toolbar     (iOS Notes and Mail): the field all words; a flat strip on the keyboard holds the buttons.
 *  3 Hotbar      (a game's hotbar under its chat line): the dock stays in shape, its three tabs swapped for the tools.
 *  4 Notepad     (a notepad pulled up over the table): the field opens into a tall sheet; the conversation dims.
 *  5 Panel       (a lift's button panel): the buttons stand in a column at the field's right; the field as tall as it.
 *
 * Drawn on the page (the dev page is a web page) like GlassDock; the pick is built in PearKit's Composer.
 */
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AddFanIcon, AddStack, Icon, IconButton, type standardAddItems } from '../kit';

type AddItem = ReturnType<typeof standardAddItems>[number];
import { GLASS_EASE, GLASS_GEL } from '../pending-pearkit/glass';

// ---- whether the field is being written in: the app hides the dock while it is ----
let typing = false;
const subs = new Set<() => void>();
export function setTyping(v: boolean) {
  if (typing === v) return;
  typing = v;
  subs.forEach((f) => f());
}
/** True while the proposal's field is being written in (App hides the dock). */
export function useTyping(): boolean {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => typing, () => typing);
}

/** A long message, for the example "A long message". */
export const LONG_DRAFT =
  'Here is what I want for the release notes. First, the mic is back on the phone and on the computer, and it writes on the device. ' +
  'Second, messages can be deleted for you or for everyone. Third, the add button opens the stack of cards. ' +
  'Fourth, the field takes the whole width while you write, so you can read everything you wrote before you send it. ' +
  'And last, check every screen in both themes before we ship.';

const B = 44; // the mic's size: every button here
const LINE = 21;
const FONT = 16;
const DOCK_TINT = 'rgba(40,43,37,.62)';
const DOCK_RIM =
  'inset 1px 1.2px .5px rgba(255,255,255,.26), inset -.5px -1px 1px rgba(0,0,0,.42), 0 14px 30px -6px rgba(0,0,0,.55), 0 2px 6px rgba(0,0,0,.3)';
const dockSkin: React.CSSProperties = {
  background: `linear-gradient(165deg, rgba(255,255,255,.14), rgba(255,255,255,.025) 38%, rgba(255,255,255,0) 60%, rgba(255,255,255,.05)), ${DOCK_TINT}`,
  boxShadow: DOCK_RIM,
  WebkitBackdropFilter: 'blur(22px) saturate(1.8)',
  backdropFilter: 'blur(22px) saturate(1.8)',
} as React.CSSProperties;
const ease = (props: string[], s = 0.42, curve = GLASS_EASE) => props.map((p) => `${p} ${s}s ${curve}`).join(', ');

export interface TypingFieldProps {
  option: number;
  value: string;
  onChangeText: (t: string) => void;
  onSend: () => void;
  sending?: boolean;
  /** Something besides words waits to be sent. */
  sendable?: boolean;
  disabled?: boolean;
  placeholder: string;
  replyTo?: { name: string; text: string } | null;
  onCancelReply?: () => void;
  addItems: AddItem[];
  addDisabled?: boolean;
  /** The mic (Dictate.tsx's MicButton, 44). */
  mic: React.ReactNode;
  onBack?: () => void;
  inputRef: React.MutableRefObject<unknown>;
}

export function TypingField(p: TypingFieldProps) {
  const { option, value, onChangeText, placeholder, disabled } = p;
  const [focused, setFocused] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const active = focused || addOpen;
  useEffect(() => setTyping(active), [active]);
  useEffect(() => () => setTyping(false), []);

  // the field's height: its lines, up to a limit, then it scrolls inside
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const [lines, setLines] = useState(1);
  const maxLines = option === 4 && active ? 18 : 10;
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = '0px';
    const n = Math.max(1, Math.round((el.scrollHeight - 0) / LINE));
    el.style.height = '';
    setLines(n);
  }, [value, active, option]);
  const shown = Math.min(lines, maxLines);

  const can = (!!value.trim() || !!p.sendable) && !p.sending && !disabled;
  const send = () => {
    if (can) p.onSend();
  };
  // a press on a button keeps the words' focus (and so the writing shape); the add stack holds it by itself
  const keep = { onMouseDown: (e: React.MouseEvent) => e.preventDefault() };

  const textarea = (extra: React.CSSProperties) => (
    <textarea
      ref={(el) => {
        ta.current = el;
        p.inputRef.current = el;
      }}
      value={value}
      onChange={(e) => onChangeText(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      aria-label={placeholder}
      disabled={disabled}
      rows={1}
      data-testid="typing-field"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia('(pointer: coarse)').matches) {
          e.preventDefault();
          send();
        }
      }}
      style={{
        display: 'block', width: '100%', boxSizing: 'border-box', resize: 'none', border: 0, outline: 'none', background: 'transparent',
        color: 'var(--color-foreground, #f2f2ee)', font: 'inherit', fontSize: FONT, lineHeight: `${LINE}px`, fontWeight: 500,
        height: shown * LINE, overflowY: lines > maxLines ? 'auto' : 'hidden', padding: 0, margin: 0,
        transition: ease(['height'], 0.28),
        ...extra,
      }}
    />
  );
  // the add button at the mic's size: the fan icon 22, the press area 44 (Guy: "absolutely tiny ... too far to the right")
  const add = (
    <div style={{ width: B, height: B, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }} data-testid="typing-add">
      <AddStack size="lg" icon={<AddFanIcon size={24} />} accessibilityLabel="Add to the message" disabled={p.addDisabled} items={p.addItems} onOpenChange={setAddOpen} />
    </div>
  );
  const mic = <div style={{ flex: 'none' }} {...keep}>{p.mic}</div>;
  const sendBtn = (
    <div style={{ flex: 'none' }} {...keep}>
      <IconButton
        icon="arrow-up"
        size="lg"
        variant="solid"
        style={{ width: B, height: B, borderRadius: B / 2 }}
        disabled={!can}
        accessibilityLabel={p.sending ? 'Sending' : 'Send'}
        onPress={send}
        testID="typing-send"
      />
    </div>
  );
  const back = (icon: 'chevron-left' | 'chevron-down' = 'chevron-left', glass = true) => (
    <button
      type="button"
      aria-label={icon === 'chevron-down' ? 'Done writing' : 'Back'}
      data-testid="typing-back"
      className={glass ? 'rkc-gbtn rkc-glass-dark' : undefined}
      onClick={() => {
        if (icon === 'chevron-down') ta.current?.blur();
        else {
          ta.current?.blur();
          p.onBack?.();
        }
      }}
      style={{ width: B, height: B, borderRadius: B / 2, border: 0, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none', background: glass ? undefined : 'transparent', WebkitTapHighlightColor: 'transparent' } as React.CSSProperties}
    >
      <Icon name={icon} size={26} tone="icon-strong" emboss />
    </button>
  );
  const reply = p.replyTo ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 6px 6px' }}>
      <div style={{ flex: 1, minWidth: 0, borderLeft: '2px solid rgba(129,199,92,.6)', paddingLeft: 8, fontSize: 12, lineHeight: '16px' }}>
        <div style={{ fontWeight: 600, color: 'var(--color-primary-text, #9fd67a)' }}>Replying to {p.replyTo.name}</div>
        <div style={{ opacity: 0.6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.replyTo.text}</div>
      </div>
      {p.onCancelReply ? <IconButton icon="close" size="xs" accessibilityLabel="Cancel the reply" onPress={p.onCancelReply} /> : null}
    </div>
  ) : null;

  const fieldPad = (B - LINE) / 2;

  // ---- 1 Footer bar: one box, always; at rest one line with the buttons at its end, writing: a footer under the words
  if (option === 1) {
    const toolsW = 3 * B + 2 * 2;
    return (
      <div data-testid="typing-1" style={{ margin: active ? '0 -8px' : '0', transition: ease(['margin']) }}>
        {reply}
        <div
          className="rkc-field-glass"
          style={{ position: 'relative', borderRadius: active ? 24 : 26, padding: 4, transition: ease(['border-radius']) }}
        >
          <div
            style={{
              padding: active ? `10px 10px ${B + 8}px 12px` : `${fieldPad}px ${toolsW + 6}px ${fieldPad}px 12px`,
              transition: ease(['padding'], 0.42, GLASS_GEL),
            }}
          >
            {textarea({})}
          </div>
          {/* the footer: back on the left, the tools on the right; at rest the tools are the end of the one line */}
          <div style={{ position: 'absolute', left: 4, bottom: 4, opacity: active ? 1 : 0, transform: active ? 'scale(1)' : 'scale(.6)', pointerEvents: active ? 'auto' : 'none', transition: ease(['opacity', 'transform'], 0.34) }} {...keep}>
            {back()}
          </div>
          <div style={{ position: 'absolute', right: 4, bottom: 4, display: 'flex', gap: 2 }}>
            {add}
            {mic}
            {sendBtn}
          </div>
          <div aria-hidden style={{ position: 'absolute', left: 14, right: 14, bottom: B + 6, height: 1, background: 'rgba(255,255,255,.07)', opacity: active ? 1 : 0, transition: ease(['opacity']) }} />
        </div>
      </div>
    );
  }

  // ---- 2 Toolbar: the field all words, a flat strip of buttons on the keyboard ----
  if (option === 2) {
    return (
      <div data-testid="typing-2">
        {reply}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: active ? 0 : 6, margin: active ? '0 -8px' : 0, transition: ease(['margin', 'gap']) }}>
          <div className="rkc-field-glass" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-end', paddingLeft: 14, minHeight: B }}>
            <div style={{ flex: 1, minWidth: 0, padding: `${fieldPad}px ${active ? 14 : 0}px ${fieldPad}px 0`, transition: ease(['padding']) }}>{textarea({})}</div>
            <div style={{ width: active ? 0 : B, opacity: active ? 0 : 1, overflow: 'hidden', transition: ease(['width', 'opacity'], 0.3) }}>{active ? null : add}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, width: active ? 0 : 2 * B + 6, opacity: active ? 0 : 1, overflow: 'hidden', transition: ease(['width', 'opacity'], 0.3) }}>
            {active ? null : (
              <>
                {mic}
                {sendBtn}
              </>
            )}
          </div>
        </div>
        {/* the strip: from screen edge to screen edge, on the keyboard */}
        <div
          style={{
            margin: '0 -12px', overflow: 'hidden', maxHeight: active ? B + 12 : 0, opacity: active ? 1 : 0,
            transform: active ? 'translateY(0)' : 'translateY(14px)',
            transition: ease(['max-height', 'opacity', 'transform']),
          }}
        >
          <div
            style={{ marginTop: 8, height: B + 4, display: 'flex', alignItems: 'center', gap: 4, padding: '0 10px', borderTop: '1px solid rgba(255,255,255,.08)', background: 'rgba(9,10,9,.55)', WebkitBackdropFilter: 'blur(18px)', backdropFilter: 'blur(18px)' } as React.CSSProperties}
            {...keep}
          >
            {back('chevron-left', false)}
            <div style={{ flex: 1 }} />
            {active ? add : null}
            {active ? mic : null}
            {active ? sendBtn : null}
          </div>
        </div>
      </div>
    );
  }

  // ---- 3 Hotbar, 4 Notepad, 5 Panel: one frame, so the field is the same field at rest and while writing ----
  const H = 54; // the dock's 62 in the page's 1.15 zoom
  const railH = 4 * B + 3 * 6;
  const pop = (i: number, name = 'rkc-rail-in'): React.CSSProperties => ({ animation: `${name} .38s ${GLASS_GEL} ${0.1 + 0.05 * i}s both` });
  return (
    <div data-testid={`typing-${option}`} style={{ position: 'relative' }}>
      <div style={{ position: 'relative' }}>
        {reply}
        <div style={{ display: 'flex', alignItems: option === 5 && active ? 'stretch' : 'flex-end', gap: 6, margin: active ? '0 -8px' : 0, transition: ease(['margin']) }}>
          <div
            className="rkc-field-glass"
            style={{
              flex: 1, minWidth: 0, display: 'flex', flexDirection: active ? 'column' : 'row', alignItems: active ? 'stretch' : 'flex-end',
              paddingLeft: active ? 0 : 14, minHeight: option === 5 && active ? railH : B, boxSizing: 'border-box',
              borderRadius: option === 4 && active ? 26 : undefined,
              animation: option === 4 && active ? `rkc-sheet-up .42s ${GLASS_GEL} both` : undefined,
              // 4: the conversation dims behind the notepad (a press on it puts the notepad down: the field loses focus)
              boxShadow: option === 4 && active ? '0 0 0 200vmax rgba(0,0,0,.5)' : undefined,
            }}
          >
            {option === 4 && active ? (
              <div style={{ display: 'flex', justifyContent: 'center' }} {...keep}>
                <button type="button" aria-label="Done writing" data-testid="typing-down" onClick={() => ta.current?.blur()} style={{ border: 0, background: 'transparent', padding: '8px 30px 6px', cursor: 'pointer' }}>
                  <div style={{ width: 38, height: 5, borderRadius: 3, background: 'rgba(255,255,255,.28)' }} />
                </button>
              </div>
            ) : null}
            <div style={{ flex: 1, minWidth: 0, padding: active ? (option === 4 ? '0 16px' : '12px 16px') : `${fieldPad}px 0` }}>
              {textarea(active && option === 4 ? { minHeight: 8 * LINE } : active && option === 5 ? { minHeight: railH - 24 } : {})}
            </div>
            {active ? null : add}
            {option === 4 && active ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: 8 }} {...keep}>
                <div style={pop(0)}>{back()}</div>
                <div style={{ flex: 1 }} />
                <div style={pop(1)}>{add}</div>
                <div style={pop(2)}>{mic}</div>
                <div style={pop(3)}>{sendBtn}</div>
              </div>
            ) : null}
          </div>
          {active ? null : mic}
          {active ? null : sendBtn}
          {option === 5 && active ? (
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: 6 }} {...keep}>
              {[back('chevron-down'), add, mic, sendBtn].map((el, i) => (
                <div key={i} style={pop(3 - i)}>
                  {el}
                </div>
              ))}
            </div>
          ) : null}
        </div>
        {/* 3: the dock's own shape under the field, its three tabs swapped for the tools */}
        {option === 3 && active ? (
          <div style={{ position: 'relative', height: H, margin: '8px -6px 0' }}>
            <div style={{ position: 'absolute', left: 0, top: 0, width: H, height: H, borderRadius: H / 2, ...dockSkin, display: 'flex', alignItems: 'center', justifyContent: 'center', ...pop(0, 'rkc-glass-in') }} {...keep}>
              {back('chevron-left', false)}
            </div>
            <div style={{ position: 'absolute', left: H + 13, right: 0, top: 0, height: H, borderRadius: H / 2, ...dockSkin, display: 'flex', alignItems: 'center', justifyContent: 'space-around', padding: '0 10px', ...pop(0, 'rkc-glass-in') }}>
              <div style={pop(1)}>{add}</div>
              <div style={pop(2)} {...keep}>{mic}</div>
              <div style={pop(3)}>{sendBtn}</div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The few keyframes the options use (added once to the page). */
export const TYPING_CSS = `
@keyframes rkc-sheet-up{from{opacity:.4;transform:translateY(40px) scaleY(.6);transform-origin:bottom}to{opacity:1;transform:none}}
@keyframes rkc-rail-in{from{opacity:0;transform:translateY(16px) scale(.7)}to{opacity:1;transform:none}}
`;
