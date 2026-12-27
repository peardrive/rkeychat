import { describe, expect, it } from 'vitest';
import { createStallWatch, KEEP_MS, requestWords, stallWords } from './stalls';

describe('the stall watch', () => {
  it('keeps what was long enough, and only the last minute', () => {
    let t = 1_000_000;
    const w = createStallWatch({ now: () => t });
    w.still(120); // a short one is nothing
    w.still(900);
    w.late(1200);
    w.request('GET /api/files', 300);
    w.request('GET /api/files', 4200);
    expect(w.recent().map((s) => s.kind)).toEqual(['still', 'late', 'slow']);
    t += KEEP_MS + 1;
    w.still(500);
    expect(w.recent().map((s) => s.ms)).toEqual([500]);
  });

  it('tells a listener as it happens, and a broken listener stops nothing', () => {
    const w = createStallWatch({ now: () => 5 });
    const seen: string[] = [];
    w.on(() => { throw new Error('no'); });
    const off = w.on((s) => seen.push(stallWords(s)));
    w.still(2340);
    w.late(1000);
    w.request('POST /api/upload', 8000);
    off();
    w.still(999);
    expect(seen).toEqual(['the page stood still 2.3 s', 'a press waited 1.0 s before the page took it', 'slow answer, 8.0 s: POST /api/upload']);
  });

  it('never keeps a measure that makes no sense', () => {
    const w = createStallWatch({ now: () => 5 });
    w.still(Number.NaN);
    w.late(-40);
    w.late(99 * 60_000); // a clock of another kind, not a wait
    expect(w.recent()).toEqual([]);
  });

  it('names a request without its query', () => {
    expect(requestWords('GET', '/api/messages?room=abc&conv=main')).toBe('GET /api/messages');
  });
});

describe('the stalls in a note', () => {
  it('gives a note that starts the minute before it, then each stall as it happens, and nothing once it stopped', async () => {
    const { followStalls } = await import('../debugNotes');
    let t = Date.now();
    const w = createStallWatch({ now: () => t });
    const steps: string[] = [];
    const listeners = new Set<() => void>();
    const trace = {
      active: false,
      step: (_kind: string, text: string) => { steps.push(text); listeners.forEach((fn) => fn()); },
      onChange: (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn); },
    };
    followStalls({ trace } as never, w);
    t -= 12_000;
    w.still(2000); // twelve seconds before the note
    t += 12_000;
    expect(steps).toEqual([]);
    trace.active = true;
    trace.step('ui', 'note started');
    w.late(700);
    trace.active = false;
    listeners.forEach((fn) => fn());
    w.still(3000);
    expect(steps).toEqual(['note started', '12 s before the note: the page stood still 2.0 s', 'a press waited 0.7 s before the page took it']);
  });
});
