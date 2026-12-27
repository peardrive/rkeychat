/**
 * Debug notes: the one module every app gets (pearkit/src/debug). A voice note plus every step taken while it
 * ran, saved by the daemon (`POST /api/debug/note`) into the notes space, so an agent on the Mac can pull it.
 */
import { createDebugNotes, type DebugNotes, type NoteSink } from 'pearkit';
import { getApi } from './api';
import { describeFrom, whereFrom, type WhereInput } from './debug/where';
import { screenWords } from './pending-pearkit/screenFit';
import { pageStalls, stallWords, type StallWatch } from './debug/stalls';

let whereNow: () => WhereInput = () => ({ page: 'home' });

/** The app tells the notes where it is (App.tsx keeps this current). */
export function setDebugWhere(fn: () => WhereInput) {
  whereNow = fn;
}

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK) s += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  return btoa(s);
}

/** Only for a daemon older than note-audio (the phone until its src copy), which takes the audio inside JSON. */
export const OLD_DAEMON_NOTE_BYTES = 6 * 1024 * 1024;

/**
 * A note that could not be saved is never thrown away (2026-12-04: an 8-minute note was refused and lost). Its
 * recording and its steps are handed to the browser as downloads, and the error says so.
 */
export function keepLocally(note: { id: string; blob?: Blob | null; steps?: unknown[]; meta?: unknown }, doc: Document | undefined = globalThis.document): string[] {
  if (!doc?.createElement || typeof URL === 'undefined' || !URL.createObjectURL) return [];
  const kept: string[] = [];
  const give = (blob: Blob, name: string) => {
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    doc.body?.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    kept.push(name);
  };
  if (note.blob && note.blob.size) give(note.blob, `debug-note-${note.id}.${/ogg/.test(note.blob.type) ? 'ogg' : /mp4|m4a/.test(note.blob.type) ? 'm4a' : 'webm'}`);
  give(new Blob([JSON.stringify({ meta: note.meta ?? null, steps: note.steps ?? [] }, null, 1)], { type: 'application/json' }), `debug-note-${note.id}.json`);
  return kept;
}

type NoteToSave = { id: string; blob?: Blob | null; type?: string | null; steps: unknown[]; meta: Record<string, unknown> };

/**
 * Save one note: the recording streamed to the daemon as it is (no size limit: it is a file in the notes space),
 * then the steps. A daemon that has no note-audio route yet gets the audio inside the JSON, as before. If anything
 * fails, the recording and the steps are downloaded on this device: a note is never lost.
 */
export async function saveNote(note: NoteToSave, api = getApi()) {
  try {
    const audioType = note.type ?? note.blob?.type ?? null;
    if (!note.blob || !note.blob.size) return await api.debugSaveNote({ id: note.id, audio: null, audioType, trace: note.steps, meta: note.meta });
    try {
      await api.debugSaveNoteAudio(note.id, note.blob);
      return await api.debugSaveNote({ id: note.id, audio: null, audioFile: true, audioType, trace: note.steps, meta: note.meta });
    } catch (e) {
      if ((e as { status?: number })?.status !== 404) throw e;
      if (note.blob.size > OLD_DAEMON_NOTE_BYTES) throw new Error(`this device's daemon is older and takes ${OLD_DAEMON_NOTE_BYTES / 1048576} MB of recording; this one is ${(note.blob.size / 1048576).toFixed(1)} MB`);
      return await api.debugSaveNote({ id: note.id, audio: await toBase64(note.blob), audioType, trace: note.steps, meta: note.meta });
    }
  } catch (e) {
    const kept = keepLocally(note);
    const why = (e as Error)?.message ?? String(e);
    const message = kept.length ? `Could not save the note (${why}). Nothing is lost: it was downloaded as ${kept.join(' and ')}.` : `Could not save the note: ${why}`;
    for (const fn of failedListeners) fn(message);
    throw new Error(message);
  }
}

/** Who hears that a note could not be saved (DebugButton shows it: PearKit's button lets the error drop). */
const failedListeners = new Set<(message: string) => void>();
export function onNoteSaveFailed(fn: (message: string) => void): () => void {
  failedListeners.add(fn);
  return () => failedListeners.delete(fn);
}

let notes: DebugNotes | null = null;

/**
 * The live dev page (`npm run dev:phone`, Guy 2026-12-07): its notes go to the dev server on the Mac as they are taken
 * (scripts/dev-notes-plugin.mjs), the voice about once a second and the steps every few seconds, into
 * ~/.anjou/dev-notes/rkeychat. Only when VITE_DEV_NOTES is set; the app's build never has it.
 */
export const DEV_NOTES = import.meta.env?.VITE_DEV_NOTES === '1';
const devPost = async (route: string, body: BodyInit, q = '') => {
  const r = await fetch(`/__dev-notes/${route}${q}`, { method: 'POST', body });
  if (!r.ok) throw new Error(`the dev server refused the note (${r.status})`);
  return r.json();
};
const devSink: NoteSink = {
  begin: ({ id, type, meta }) => devPost('begin', JSON.stringify({ id, type, meta })),
  chunk: (id, data) => devPost('chunk', data, `?id=${encodeURIComponent(id)}&type=${encodeURIComponent(data.type)}`),
  steps: (id, steps) => devPost('steps', JSON.stringify({ steps }), `?id=${encodeURIComponent(id)}`),
};
async function devSave(note: NoteToSave & { streamed?: boolean }) {
  const type = note.type ?? note.blob?.type ?? '';
  if (note.blob?.size && !note.streamed) await devPost('audio', note.blob, `?id=${encodeURIComponent(note.id)}&type=${encodeURIComponent(type)}`);
  return devPost('save', JSON.stringify({ id: note.id, trace: note.steps, meta: note.meta }));
}

/** The one notes object; made on first use (it installs document listeners). */
export function debugNotes(): DebugNotes {
  if (notes) return notes;
  notes = createDebugNotes({
    app: 'rkeychat',
    // `screen`: the page's own measures (its size, the visible part, the phone's top zone, the keyboard, tab or home
    // screen), so a note about something hidden under the top of the screen says what the screen was
    where: () => ({ ...whereFrom(whereNow()), screen: screenWords() }) as unknown as Record<string, unknown>,
    describe: (target, hit) => describeFrom(target, hit),
    ...(DEV_NOTES ? { sink: devSink, save: (note) => devSave(note as never) } : { save: (note) => saveNote(note) }),
  });
  followScreen(notes);
  followStalls(notes);
  return notes;
}

/** A step in the trace each time the screen's measures change (a keyboard up or down, a turn of the phone). */
function followScreen(n: DebugNotes) {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  let said = screenWords();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const tell = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const now = screenWords();
      if (now === said) return;
      said = now;
      try { n.trace.step('state', `screen: ${now}`); } catch { /* the trace is not there to break the page */ }
    }, 300);
  };
  window.visualViewport.addEventListener('resize', tell);
  window.visualViewport.addEventListener('scroll', tell);
  window.addEventListener('resize', tell);
}

/**
 * The page's stalls in the trace (debug/stalls.ts): a note that starts is given the last minute before it, since a
 * note is begun after the thing went wrong, and each stall while it records is a step.
 */
export function followStalls(n: Pick<DebugNotes, 'trace'>, watch: StallWatch = pageStalls()) {
  const say = (text: string) => {
    try { n.trace.step('state', text); } catch { /* the trace is not there to break the page */ }
  };
  let on = false;
  n.trace.onChange(() => {
    const now = n.trace.active;
    if (now === on) return;
    on = now;
    if (!now) return;
    const at = Date.now();
    for (const s of watch.recent(at)) say(`${Math.max(1, Math.round((at - s.at) / 1000))} s before the note: ${stallWords(s)}`);
  });
  watch.on((s) => { if (n.trace.active) say(stallWords(s)); });
}
