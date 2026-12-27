/**
 * When the page stood still, when a press waited, which answers were slow: the last minute of it, kept in memory.
 *
 * Guy, 2026-12-27 (debug notes 21-33-07 and 21-37-58): "I was hitting it, and it wasn't doing anything. See if you
 * can grab the logs from just the last couple of seconds to figure out why"; "It keeps, like, hanging up for a second
 * and then not doing anything ... whatever that hang up is, we need to figure out." There were no such logs: a note's
 * trace held the presses and nothing about the page itself. Now a note that starts is given the last minute, and
 * every stall while it records is a line of its trace.
 *
 * Three measures, none of which reads what is on the page:
 *  - still: a timer that should come every 100 ms came late, so the page could not run anything in between;
 *  - late: a press reached the page long after the finger did;
 *  - slow: a request to the daemon took long to be answered (its method and path, never its query or its body).
 */
export type Stall = { at: number; kind: 'still' | 'late' | 'slow'; ms: number; what?: string };

export const KEEP_MS = 60_000;
const MOST = 120;

export interface StallWatch {
  still(ms: number, at?: number): void;
  late(ms: number, at?: number): void;
  request(what: string, ms: number, at?: number): void;
  /** What happened in the last minute, oldest first. */
  recent(at?: number): Stall[];
  on(fn: (s: Stall) => void): () => void;
}

export function createStallWatch({ now = () => Date.now(), stillMs = 400, lateMs = 300, slowMs = 1500 }: { now?: () => number; stillMs?: number; lateMs?: number; slowMs?: number } = {}): StallWatch {
  const kept: Stall[] = [];
  const listeners = new Set<(s: Stall) => void>();
  const add = (s: Stall) => {
    kept.push(s);
    while (kept.length > MOST || (kept.length && kept[0].at < s.at - KEEP_MS)) kept.shift();
    for (const fn of listeners) {
      try { fn(s); } catch { /* a listener never breaks the page */ }
    }
  };
  const ok = (ms: number) => Number.isFinite(ms) && ms > 0 && ms < 10 * 60_000;
  return {
    still: (ms, at = now()) => { if (ok(ms) && ms >= stillMs) add({ at, kind: 'still', ms: Math.round(ms) }); },
    late: (ms, at = now()) => { if (ok(ms) && ms >= lateMs) add({ at, kind: 'late', ms: Math.round(ms) }); },
    request: (what, ms, at = now()) => { if (ok(ms) && ms >= slowMs) add({ at, kind: 'slow', ms: Math.round(ms), what }); },
    recent: (at = now()) => kept.filter((s) => s.at >= at - KEEP_MS),
    on: (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** One stall as a line of a note's trace. */
export function stallWords(s: Stall): string {
  if (s.kind === 'still') return `the page stood still ${secs(s.ms)}`;
  if (s.kind === 'late') return `a press waited ${secs(s.ms)} before the page took it`;
  return `slow answer, ${secs(s.ms)}: ${s.what ?? 'a request'}`;
}

/** What a request is called in the trace: its method and path. The query (a room, a name) is left out. */
export const requestWords = (method: string, path: string) => `${method} ${path.split('?')[0]}`;

let watch: StallWatch | null = null;

/** The page's one watch. The first call starts the timer and listens for presses. */
export function pageStalls(): StallWatch {
  if (watch) return watch;
  const w = (watch = createStallWatch());
  if (typeof window === 'undefined' || typeof document === 'undefined' || typeof performance === 'undefined') return w;
  const TICK = 100;
  let last = performance.now();
  let away = document.hidden; // a page that is not shown is slowed on purpose: that is not a stall
  setInterval(() => {
    const t = performance.now();
    const gap = t - last - TICK;
    last = t;
    if (document.hidden || away) {
      away = document.hidden;
      return;
    }
    w.still(gap);
  }, TICK);
  document.addEventListener('visibilitychange', () => { away = true; });
  document.addEventListener('pointerdown', (e) => {
    if (document.hidden || away) return;
    w.late(performance.now() - e.timeStamp);
  }, true);
  return w;
}
