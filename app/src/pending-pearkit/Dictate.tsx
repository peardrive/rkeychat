/**
 * Talk to it (Guy, 2026-12-16: "a microphone button that is our ... speech to text model and system that we did a long
 * time ago, and even had a really clever 'when you see this output, correct it to this' system ... especially in the
 * context of any particular project ... that is absolutely the biggest barrier right now to me using this").
 *
 * What exists in the daemon already (src/live.js, src/stt.js, src/glossary.js): the page streams 16 kHz PCM over the
 * `/api/live` WebSocket, Parakeet (sherpa-onnx) writes it down on the computer about once a second and sends the words
 * back as they grow, the glossary fixes them ("pair core" → pearcore), and a dictated message is signed `via: 'voice'`
 * so the agents read it as spoken. What the old page had and the projects shell lost is the mic, and what is new here
 * is that a fix is kept per project.
 *
 * On the live dev page the engine is a stand-in (`standInEngine`): the phone's own microphone gives the level, and
 * the words are the example's, written out at speaking pace, so every option is tried on the same sentence. The real
 * engine is the /api/live socket, put in when the pick is built.
 *
 * Five ways to hold the mic, the proposal `speak` (proposals/registry.ts): `useSpeak(option)` hands the glass
 * composer its pieces (the mic beside the field, a mic in place of Send, the words above, a record bar in place of
 * the field), and every option has the same fixes strip once the words are in.
 */
import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import { Icon, Text, cn } from '../kit';
import { GLASS_EASE } from './glass';
import { MOCK } from '../api';

// ---- the fixes, kept per project ----------------------------------------------------------------------------

/**
 * heard → meant, per project: the daemon keeps them (GET /api/glossary?project=, POST /api/glossary/learn with the
 * project), this is the page's copy for marking the words as they come in. The dev page keeps them here only.
 */
const fixes = new Map<string, Map<string, string>>();
const fixesOf = (project: string) => {
  let m = fixes.get(project);
  if (!m) fixes.set(project, (m = new Map([['pair core', 'pearcore']])));
  return m;
};
/** Fetch a project's fixes from the daemon (the shared ones and the project's own). */
export async function loadFixes(project: string): Promise<void> {
  if (MOCK) return;
  try {
    const res = await fetch(`/api/glossary?project=${encodeURIComponent(project)}`);
    if (!res.ok) return;
    const g = (await res.json()) as Record<string, string>;
    fixes.set(project, new Map(Object.entries(g).map(([k, v]) => [k.toLowerCase(), String(v)])));
  } catch {
    /* offline: the words still come in, unfixed */
  }
}
/** The words a recognizer should listen for: every fix's meaning, and the project's name. */
export const hintWords = (project: string) => [...new Set([project, ...fixesOf(project).values()].filter(Boolean))];
export function teachFix(project: string, heard: string, meant: string) {
  fixesOf(project).set(heard.toLowerCase().trim(), meant.trim());
  if (!MOCK) void fetch('/api/glossary/learn', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairs: [[heard, meant]], project }) }).catch(() => {});
}
export interface Piece { text: string; fixed?: string }
/** The words, with every known fix put in (whole words only, any case); each fixed phrase is one piece. */
export function applyFixes(project: string, text: string): Piece[] {
  const list = [...fixesOf(project).entries()].sort((a, b) => b[0].length - a[0].length);
  const words = text.split(/\s+/).filter(Boolean);
  const out: Piece[] = [];
  for (let i = 0; i < words.length; ) {
    let hit: [string, string, number] | null = null;
    for (const [heard, meant] of list) {
      const n = heard.split(' ').length;
      const bare = words.slice(i, i + n).join(' ').toLowerCase().replace(/[.,!?;:]+$/, '');
      if (bare === heard) {
        const tail = words[i + n - 1].match(/[.,!?;:]+$/)?.[0] ?? '';
        hit = [meant + tail, words.slice(i, i + n).join(' '), n];
        break;
      }
    }
    if (hit) {
      out.push({ text: hit[0], fixed: hit[1] });
      i += hit[2];
    } else out.push({ text: words[i++] });
  }
  return out;
}
const joinPieces = (p: Piece[]) => p.map((x) => x.text).join(' ');

// ---- the engine ------------------------------------------------------------------------------------------------

export interface EngineHandlers {
  onLevel: (level: number) => void;
  /** Everything heard so far, as raw words (the fixes are put in by the caller). */
  onWords: (raw: string) => void;
  onError: (words: string) => void;
}
export interface EngineSession {
  /** Stop listening; resolves with the last words. */
  stop: () => Promise<string>;
  cancel: () => void;
}
export type Engine = (h: EngineHandlers) => EngineSession;

/** The examples' sentences, as Parakeet would hear them. */
const SAID: Record<number, string> = {
  1: 'can you check why pair core sync is stuck on the zorin box again and tell me what you find',
  2: 'the pair drive release notes need the new share row from yesterday',
  3: '',
};

/** The dev page's engine: the real microphone's level, the example's words at speaking pace. */
export function standInEngine(example: number): Engine {
  return (h) => {
    let alive = true;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let frame = 0;
    const words = (SAID[example] ?? SAID[1]).split(' ').filter(Boolean);
    let said = 0;
    const t0 = performance.now();
    // the level: the phone's mic if it lets us, otherwise a voice-like wobble
    const fake = () => {
      const t = (performance.now() - t0) / 1000;
      h.onLevel(Math.max(0, 0.35 + 0.3 * Math.sin(t * 9.1) * Math.sin(t * 2.3) + 0.15 * Math.random()));
      frame = requestAnimationFrame(fake);
    };
    if (example === 3) {
      const t = setTimeout(() => alive && h.onError('The MacBook writes your words, and it is asleep.'), 900);
      return { stop: async () => (clearTimeout(t), ''), cancel: () => clearTimeout(t) };
    }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!alive) return stream.getTracks().forEach((t) => t.stop());
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctx = new AC();
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(an);
        const buf = new Uint8Array(an.fftSize);
        const tick = () => {
          an.getByteTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += ((v - 128) / 128) ** 2;
          h.onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
          frame = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        if (alive) fake();
      }
    })();
    // words come back in bursts, about once a second, as the rolling transcription does
    const timer = setInterval(() => {
      if (said >= words.length) return;
      said = Math.min(words.length, said + 2 + Math.floor(Math.random() * 3));
      h.onWords(words.slice(0, said).join(' '));
    }, 520);
    const end = () => {
      alive = false;
      clearInterval(timer);
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
    };
    return {
      stop: async () => {
        end();
        return words.join(' '); // the last pass hears the whole of it
      },
      cancel: end,
    };
  };
}

/** The phone app's own recognizer (rkcMobile.listen, rkeychat--mobile App.js): on the phone, words written on it. */
const phoneBridge = () => (globalThis as { rkcMobile?: { listen?: (cmd: object) => boolean } }).rkcMobile?.listen;
export function phoneEngine(project: string): Engine {
  return (h) => {
    const listen = phoneBridge()!;
    let last = '';
    let finish: ((t: string) => void) | null = null;
    const onEvent = (e: Event) => {
      const d = (e as CustomEvent).detail as { kind: string; text?: string; level?: number; error?: string };
      if (d.kind === 'words') h.onWords((last = d.text ?? ''));
      else if (d.kind === 'level') h.onLevel(d.level ?? 0);
      else if (d.kind === 'error') h.onError(d.error ?? 'The phone could not write the words.');
      else if (d.kind === 'end') {
        last = d.text ?? last;
        finish?.(last);
        off();
      }
    };
    const off = () => window.removeEventListener('rkc-listen', onEvent);
    window.addEventListener('rkc-listen', onEvent);
    listen({ action: 'start', words: hintWords(project) });
    return {
      stop: () =>
        new Promise<string>((resolve) => {
          const t = setTimeout(() => (off(), resolve(last)), 2500);
          finish = (text) => (clearTimeout(t), resolve(text));
          listen({ action: 'stop' });
        }),
      cancel: () => {
        off();
        listen({ action: 'cancel' });
      },
    };
  };
}

/**
 * The computer's engine: the page streams the microphone as 16 kHz PCM to the daemon's /api/live socket, Parakeet
 * writes it down about every 400 ms (src/live.js), the project's fixes are put in there too.
 */
export function liveEngine(project: string): Engine {
  return (h) => {
    let alive = true;
    let opened = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let proc: ScriptProcessorNode | null = null;
    let last = '';
    const queue: ArrayBuffer[] = [];
    let finish: ((t: string) => void) | null = null;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live?project=${encodeURIComponent(project)}`);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      opened = true;
      queue.splice(0).forEach((b) => ws.send(b));
    };
    ws.onmessage = (e) => {
      let m: { type: string; text?: string; error?: string } = { type: '' };
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (m.type === 'partial') h.onWords((last = m.text ?? ''));
      else if (m.type === 'final') finish?.((last = m.text ?? last));
      else if (m.type === 'error') h.onError(m.error ?? 'The words could not be written.');
    };
    ws.onclose = () => {
      if (!opened && alive) h.onError('This device cannot write your words: the computer with rKeyChat has to be on.');
      finish?.(last);
    };
    const audioOff = () => {
      proc?.disconnect();
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
    };
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      } catch {
        if (alive) h.onError('rKeyChat may not use the microphone: allow it in the system settings.');
        ws.close();
        return;
      }
      if (!alive) return audioOff();
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      proc = ctx.createScriptProcessor(4096, 1, 1);
      const ratio = ctx.sampleRate / 16000;
      proc.onaudioprocess = (ev) => {
        if (!alive) return;
        const input = ev.inputBuffer.getChannelData(0);
        const n = Math.floor(input.length / ratio);
        const out = new Int16Array(n);
        let sum = 0;
        for (let i = 0; i < n; i++) {
          const v = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
          sum += v * v;
          out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
        }
        h.onLevel(Math.min(1, Math.sqrt(sum / (n || 1)) * 4));
        if (opened && ws.readyState === WebSocket.OPEN) ws.send(out.buffer);
        else if (ws.readyState === WebSocket.CONNECTING) queue.push(out.buffer);
      };
      src.connect(proc);
      proc.connect(ctx.destination);
    })();
    return {
      stop: () =>
        new Promise<string>((resolve) => {
          alive = false;
          audioOff();
          if (ws.readyState !== WebSocket.OPEN) return resolve(last);
          const t = setTimeout(() => resolve(last), 8000);
          finish = (text) => (clearTimeout(t), resolve(text));
          ws.send(JSON.stringify({ type: 'end' }));
        }),
      cancel: () => {
        alive = false;
        audioOff();
        ws.close();
      },
    };
  };
}

/** The engine for this page: the stand-in on the dev page, the phone's recognizer in the phone app, else the computer. */
export function realEngine(project: string, example = 1): Engine {
  if (MOCK) return standInEngine(example);
  return phoneBridge() ? phoneEngine(project) : liveEngine(project);
}

// ---- listening -------------------------------------------------------------------------------------------------

export type SpeakState = 'idle' | 'listening' | 'writing' | 'error';
export function useDictation(engine: Engine, project: string, onDone: (pieces: Piece[]) => void) {
  const [state, setState] = useState<SpeakState>('idle');
  const [level, setLevel] = useState(0);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const session = useRef<EngineSession | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  const start = useCallback(() => {
    if (session.current) return;
    setPieces([]);
    setError(null);
    setSeconds(0);
    setState('listening');
    session.current = engine({
      onLevel: setLevel,
      onWords: (raw) => setPieces(applyFixes(project, raw)),
      onError: (w) => {
        session.current?.cancel();
        session.current = null;
        setError(w);
        setState('error');
      },
    });
  }, [engine, project]);
  const stop = useCallback(async () => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    setState('writing');
    const raw = await s.stop();
    const p = applyFixes(project, raw);
    setPieces(p);
    setLevel(0);
    setState('idle');
    if (p.length) done.current(p);
  }, [project]);
  const cancel = useCallback(() => {
    session.current?.cancel();
    session.current = null;
    setPieces([]);
    setLevel(0);
    setError(null);
    setState('idle');
  }, []);
  useEffect(() => {
    if (state !== 'listening') return;
    const t0 = Date.now();
    const id = setInterval(() => setSeconds((Date.now() - t0) / 1000), 250);
    return () => clearInterval(id);
  }, [state]);
  useEffect(() => () => session.current?.cancel(), []);
  return { state, level, pieces, error, seconds, start, stop, cancel, text: joinPieces(pieces) };
}

// ---- the pieces of the mic -------------------------------------------------------------------------------------

/**
 * The mic sits in PearKit's Composer (2026-12-16, PearKit 0.4.0) between the field and Send. Guy's note the same day:
 * the field, the mic and Send all one height, a little under the dock's 62 ("that should all be one consistent
 * height"): 44, the field and Send brought to it by `.rkc-composer` (glass.tsx) until PearKit's Composer takes a size.
 */
const MIC = 44;
const COMPOSER_H = 44;

/** A round button the size of Send, dressed by the proposal `buttons` (`.rkc-gbtn`). */
function GlassRoundButton({ children, onPress, label, testID, active, disabled, size = MIC, className, ...rest }: { children: React.ReactNode; onPress?: () => void; label: string; testID?: string; active?: boolean; disabled?: boolean; size?: number; className?: string } & Record<string, unknown>) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      className={cn('rkc-gbtn rkc-glass-dark items-center justify-center rounded-full', Platform.OS === 'web' && 'cursor-pointer select-none', disabled && 'opacity-40', className)}
      style={{ width: size, height: size }}
      {...rest}
    >
      {children}
    </Pressable>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The mic: at rest a mic; listening a red stop with a ring that breathes with the voice. */
function MicButton({ listening, level, onPress, size = MIC, testID = 'speak-mic', handlers }: { listening: boolean; level: number; onPress?: () => void; size?: number; testID?: string; handlers?: object }) {
  return (
    <View style={{ width: size, height: size }}>
      {listening ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', inset: -4, borderRadius: size, borderWidth: 2, borderColor: 'rgba(255,69,58,.55)', transform: [{ scale: 1 + level * 0.22 }], transitionProperty: 'transform', transitionDuration: '90ms' } as object}
        />
      ) : null}
      <GlassRoundButton label={listening ? 'Stop listening' : 'Talk'} onPress={onPress} testID={testID} size={size} active={listening} {...(handlers ?? {})}>
        <Icon name={(listening ? 'stop-solid' : 'mic-solid') as never} size={listening ? 18 : 22} color={listening ? '#FF453A' : undefined} tone="icon-strong" emboss={!listening} />
      </GlassRoundButton>
    </View>
  );
}

/** A small glass card over the field. */
function Card({ children, className, testID }: { children: ReactNode; className?: string; testID?: string }) {
  return (
    <View className={cn('rkc-glass-surface mx-0.5 mb-1 rounded-[20px] px-3.5 py-2.5', className)} testID={testID} style={{ animation: `rkc-glass-in .25s ${GLASS_EASE} both` } as object}>
      {children}
    </View>
  );
}

/** The words, each fixed one underlined; a tap picks a word (a second tap on the next one stretches it), Fix teaches. */
function FixStrip({ pieces, project, onFixed, onClose }: { pieces: Piece[]; project: string; onFixed: (pieces: Piece[]) => void; onClose: () => void }) {
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [meant, setMeant] = useState('');
  const picked = sel ? pieces.slice(sel[0], sel[1] + 1).map((p) => p.fixed ?? p.text).join(' ').replace(/[.,!?;:]+$/, '') : '';
  const tap = (i: number) => {
    if (sel && i === sel[1] + 1 && i - sel[0] < 3) return setSel([sel[0], i]);
    if (sel && i >= sel[0] && i <= sel[1]) return setSel(null);
    setSel([i, i]);
    setMeant('');
  };
  const save = () => {
    if (!sel || !meant.trim()) return;
    teachFix(project, picked, meant);
    const next = [...pieces.slice(0, sel[0]), { text: meant.trim(), fixed: picked }, ...pieces.slice(sel[1] + 1)];
    setSel(null);
    setMeant('');
    onFixed(next);
  };
  return (
    <Card testID="speak-fixes">
      <View className="flex-row items-center gap-2 pb-1">
        <Icon name={'pencil-solid' as never} size={12} tone="subtle" />
        <Text variant="micro" tone="subtle" className="flex-1">Tap a misheard word</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Done fixing" testID="speak-fixes-done" hitSlop={8}>
          <Icon name={'x-solid' as never} size={12} tone="subtle" />
        </Pressable>
      </View>
      <View className="flex-row flex-wrap" style={{ rowGap: 4, columnGap: 4 }}>
        {pieces.map((p, i) => {
          const on = !!sel && i >= sel[0] && i <= sel[1];
          return (
            <Pressable key={i} onPress={() => tap(i)} accessibilityRole="button" accessibilityLabel={p.fixed ? `${p.text}, fixed from ${p.fixed}` : p.text} testID={`speak-word-${i}`} className={cn('rounded-md px-1', on ? 'bg-primary/30' : '')}>
              <Text variant="body" tone="foreground" style={p.fixed ? ({ textDecorationLine: 'underline', textDecorationColor: 'rgb(var(--pk-primary))', textDecorationThickness: 2, textUnderlineOffset: 3 } as object) : undefined}>
                {p.text}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {sel ? (
        <View className="mt-2 flex-row items-center gap-2">
          <Text variant="caption" tone="muted" numberOfLines={1} style={{ maxWidth: 110 }}>“{picked}” →</Text>
          <TextInput
            value={meant}
            onChangeText={setMeant}
            onSubmitEditing={save}
            autoFocus
            placeholder="what you said"
            testID="speak-fix-input"
            className="min-w-0 flex-1 rounded-full bg-overlay/[0.08] px-3 text-foreground"
            style={{ height: 34, fontSize: 16, ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) } as object}
          />
          <Pressable onPress={save} accessibilityRole="button" accessibilityLabel="Keep this fix" testID="speak-fix-save" className="h-[34px] items-center justify-center rounded-full bg-primary px-3">
            <Text variant="caption" weight="semibold" tone="primary-foreground">Fix</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

/** What the mic says when it cannot write: the gold clock of a computer away, and Try again. */
function Trouble({ words, onRetry, onClose }: { words: string; onRetry: () => void; onClose: () => void }) {
  return (
    <Card testID="speak-trouble" className="flex-row items-center gap-2.5">
      <Icon name={'clock-solid' as never} size={18} color="#E5B94E" />
      <Text variant="caption" tone="foreground" className="flex-1">{words}</Text>
      <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel="Try again" testID="speak-retry" className="rounded-full bg-overlay/10 px-3 py-1.5">
        <Text variant="caption" weight="semibold">Try again</Text>
      </Pressable>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}>
        <Icon name={'x-solid' as never} size={12} tone="subtle" />
      </Pressable>
    </Card>
  );
}

/** A live wave of the voice, for the record bar. */
function Wave({ level }: { level: number }) {
  const [bars, setBars] = useState<number[]>(() => Array(28).fill(0.08));
  useEffect(() => setBars((b) => [...b.slice(1), Math.max(0.08, level)]), [level]);
  return (
    <View className="flex-1 flex-row items-center justify-center" style={{ gap: 2.5, height: 30 }}>
      {bars.map((v, i) => (
        <View key={i} style={{ width: 3, height: 4 + v * 26, borderRadius: 2, backgroundColor: 'rgba(255,255,255,.75)' }} />
      ))}
    </View>
  );
}

// ---- the five options ------------------------------------------------------------------------------------------

export interface SpeakSlots {
  trailing?: ReactNode;
  send?: ReactNode;
  above?: ReactNode;
  field?: ReactNode;
}

/**
 * The composer's pieces for option `option` (1 Live words, 2 Hold to talk, 3 Mic or Send, 4 Captions, 5 Dictaphone).
 * `draft` and `setDraft` are the field's; `sendText` sends words straight away (the dictaphone's Send).
 */
export function useSpeak(option: number, { project, draft, setDraft, sendText, engine }: { project: string; draft: string; setDraft: (t: string) => void; sendText: (t: string) => void; engine: Engine }): SpeakSlots {
  // the field as it was when listening began: the words are added to it, live
  const base = useRef('');
  const [fixing, setFixing] = useState<Piece[] | null>(null);
  const [review, setReview] = useState<Piece[] | null>(null); // the dictaphone's words after Stop
  const [locked, setLocked] = useState(false);
  const live = option === 1 || option === 2 || option === 3;
  const put = (text: string) => setDraft(base.current ? `${base.current.replace(/\s+$/, '')} ${text}` : text);
  const d = useDictation(engine, project, (p) => {
    if (option === 5) return setReview(p);
    if (option !== 4) put(joinPieces(p));
    if (option !== 4) setFixing(p);
    else setReview(p);
  });
  useEffect(() => {
    if (live && d.state === 'listening' && d.pieces.length) put(d.text);
  }, [d.text]); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = () => {
    base.current = draft;
    setFixing(null);
    setReview(null);
    d.start();
  };
  const listening = d.state === 'listening';
  const toggle = () => (listening ? void d.stop() : begin());

  // hold to talk: down starts, up puts the words in, unless slid up to keep it listening
  const startY = useRef(0);
  const lockedRef = useRef(false);
  useEffect(() => {
    if (option !== 2 || !listening || locked) return;
    const move = (e: PointerEvent) => {
      if (startY.current - e.clientY > 60) {
        lockedRef.current = true;
        setLocked(true);
      }
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [option, listening, locked]);
  const holdHandlers = {
    onPressIn: (e: { nativeEvent: { pageY?: number; clientY?: number } }) => {
      if (listening) return;
      startY.current = e.nativeEvent.clientY ?? e.nativeEvent.pageY ?? 0;
      lockedRef.current = false;
      setLocked(false);
      begin();
    },
    onPressOut: () => {
      if (!lockedRef.current) void d.stop();
    },
  };

  const fixes = fixing && !listening ? (
    <FixStrip
      pieces={fixing}
      project={project}
      onClose={() => setFixing(null)}
      onFixed={(p) => {
        setFixing(p);
        put(joinPieces(p));
      }}
    />
  ) : null;
  const trouble = d.state === 'error' && d.error ? <Trouble words={d.error} onRetry={begin} onClose={d.cancel} /> : null;

  if (option === 2) {
    return {
      trailing: listening && locked ? <MicButton listening level={d.level} onPress={() => { setLocked(false); void d.stop(); }} testID="speak-mic" /> : <MicButton listening={listening} level={d.level} handlers={holdHandlers} testID="speak-mic" />,
      above:
        trouble ??
        (listening ? (
          <Card testID="speak-hold" className="flex-row items-center gap-2">
            <View className="h-2 w-2 rounded-full" style={{ backgroundColor: '#FF453A' }} />
            <Text variant="caption" tone="foreground" style={{ fontVariant: ['tabular-nums'] } as object}>{clock(d.seconds)}</Text>
            <Text variant="caption" tone="subtle" className="flex-1 text-right">{locked ? 'Kept listening · tap stop' : 'Let go to place · slide up to keep'}</Text>
            {!locked ? <Icon name={'chevron-up' as never} size={14} tone="subtle" /> : null}
          </Card>
        ) : fixes),
    };
  }
  if (option === 3) {
    const empty = !draft.trim();
    return {
      send: listening || (empty && d.state !== 'writing') ? <MicButton listening={listening} level={d.level} onPress={toggle} testID="speak-mic" /> : undefined,
      above: trouble ?? fixes,
    };
  }
  if (option === 4) {
    return {
      trailing: <MicButton listening={listening} level={d.level} onPress={toggle} />,
      above:
        trouble ??
        (listening || review ? (
          <Card testID="speak-caption" className="mb-2">
            <Text variant="body-lg" weight="semibold" tone="foreground" style={{ fontSize: 21, lineHeight: 28, minHeight: 28 }}>
              {(listening ? d.pieces : review ?? []).map((p, i) => (
                <Text key={i} style={p.fixed ? ({ textDecorationLine: 'underline', textDecorationColor: 'rgb(var(--pk-primary))', textUnderlineOffset: 4 } as object) : undefined}>{(i ? ' ' : '') + p.text}</Text>
              ))}
              {listening ? <Text tone="subtle"> …</Text> : null}
            </Text>
            {review && !listening ? (
              <View className="mt-2 flex-row justify-end gap-2">
                <Pressable onPress={() => setReview(null)} accessibilityRole="button" accessibilityLabel="Throw away" testID="speak-caption-drop" className="h-9 w-9 items-center justify-center rounded-full bg-overlay/10">
                  <Icon name={'x-solid' as never} size={14} tone="icon-strong" />
                </Pressable>
                <Pressable onPress={() => { put(joinPieces(review)); setFixing(review); setReview(null); }} accessibilityRole="button" accessibilityLabel="Put in the field" testID="speak-caption-ok" className="h-9 w-9 items-center justify-center rounded-full bg-primary">
                  <Icon name={'check-solid' as never} size={16} tone="primary-foreground" />
                </Pressable>
              </View>
            ) : null}
          </Card>
        ) : fixes),
    };
  }
  if (option === 5) {
    const words = listening ? d.pieces : review;
    return {
      above: trouble ?? (words && words.length ? (
        <Card testID="speak-dictaphone-words">
          <Text variant="body" tone="foreground">{joinPieces(words)}{listening ? ' …' : ''}</Text>
        </Card>
      ) : fixes),
      field: listening ? (
        <View className="rkc-glass-dark flex-1 flex-row items-center gap-2.5 rounded-[22px] px-4" style={{ height: COMPOSER_H }} testID="speak-recordbar">
          <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#FF453A' }} />
          <Text variant="caption" weight="semibold" tone="foreground" style={{ fontVariant: ['tabular-nums'], minWidth: 34 } as object}>{clock(d.seconds)}</Text>
          <Wave level={d.level} />
        </View>
      ) : review ? (
        <View className="flex-1 flex-row items-center justify-end gap-2" style={{ height: COMPOSER_H }}>
          <Pressable onPress={() => { put(joinPieces(review)); setFixing(review); setReview(null); }} accessibilityRole="button" accessibilityLabel="Edit the words" testID="speak-dictaphone-edit" className="rkc-gbtn h-[44px] flex-row items-center gap-1.5 rounded-full bg-overlay/[0.06] px-4">
            <Icon name={'pencil-solid' as never} size={14} tone="icon-strong" />
            <Text variant="caption" weight="semibold">Edit</Text>
          </Pressable>
        </View>
      ) : undefined,
      trailing: listening ? <MicButton listening level={d.level} onPress={toggle} /> : review ? null : <MicButton listening={false} level={0} onPress={toggle} />,
      send: review && !listening ? (
        <Pressable onPress={() => { sendText(joinPieces(review)); setReview(null); }} accessibilityRole="button" accessibilityLabel="Send" testID="speak-dictaphone-send" className="rkc-send items-center justify-center rounded-full bg-primary" style={{ width: MIC, height: MIC }} {...({ dataSet: { ready: '' } } as object)}>
          <Icon name="arrow-up" size={22} tone="primary-foreground" />
        </Pressable>
      ) : listening ? <View /> : undefined,
    };
  }
  // 1, Live words
  return {
    trailing: <MicButton listening={listening} level={d.level} onPress={toggle} />,
    above: trouble ?? fixes,
  };
}
