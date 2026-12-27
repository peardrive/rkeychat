/**
 * A small picture for a tile, made once from the whole file and kept.
 *
 * Found 2026-12-27, looking for the hang in Guy's debug notes ("It keeps, like, hanging up for a second and then not
 * doing anything"): both freezes of note 21-37-58 began within a second of opening Files, and that page drew every
 * tile from the whole file: eleven photographs of up to 5712 by 4284, 31.6 MB, each some 98 MB once the page has
 * opened it, all at the same moment, for tiles 48 points wide.
 *
 * So: a tile shows a picture 480 wide. It is made here in the page (no daemon has a tool to resize, and the phone's
 * least of all), one file at a time so the page never opens two whole photographs together, and kept by the file's
 * hash in the browser's own store, so the next visit makes nothing. Until it is ready the tile shows the type's
 * glyph. A picture that is small already, or that could not be made, is shown from its file as before.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';

export const SMALL_WIDTH = 480;
/** Under this a file is shown as it is: making a small one would cost more than it saves. */
export const SMALL_ENOUGH = 400_000;

export type Wanted = { hash: string; url: string; size?: number | null; mime?: string | null };
type Make = (w: Wanted) => Promise<Blob | null>;
type Store = { get(key: string): Promise<Blob | null>; put(key: string, blob: Blob): Promise<void> };

/** A picture that needs no small one: it is small, or it is already in the page's memory. */
export const asItIs = (w: Wanted) => /^(data|blob):/.test(w.url) || (w.size != null && w.size < SMALL_ENOUGH);

export interface SmallPictures {
  /** The address to draw a tile from: the small picture, the file itself, or null while the small one is made. */
  of(w: Wanted): string | null;
  ask(w: Wanted): void;
  on(fn: () => void): () => void;
  /** Counts up at every picture that became ready. */
  version(): number;
}

export function createSmallPictures({ make, store, address = (b: Blob) => URL.createObjectURL(b) }: { make: Make; store?: Store | null; address?: (b: Blob) => string }): SmallPictures {
  const ready = new Map<string, string | null>(); // hash -> address; null: could not be made, the file itself is shown
  const asked = new Set<string>();
  const listeners = new Set<() => void>();
  let line: Promise<void> = Promise.resolve(); // one at a time
  let n = 0;
  const key = (w: Wanted) => `${w.hash}:${SMALL_WIDTH}`;
  return {
    of: (w) => {
      if (asItIs(w)) return w.url;
      const got = ready.get(w.hash);
      return got === undefined ? null : got ?? w.url;
    },
    ask: (w) => {
      if (asItIs(w) || asked.has(w.hash)) return;
      asked.add(w.hash);
      line = line.then(async () => {
        let blob = store ? await store.get(key(w)).catch(() => null) : null;
        if (!blob) {
          blob = await make(w).catch(() => null);
          if (blob && store) void store.put(key(w), blob).catch(() => undefined);
        }
        ready.set(w.hash, blob ? address(blob) : null);
        n += 1;
        for (const fn of listeners) fn();
      });
    },
    on: (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    version: () => n,
  };
}

/** The whole file opened once and drawn 480 wide. Null when this browser cannot read it. */
export async function makeSmall(w: Wanted): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  const res = await fetch(w.url);
  if (!res.ok) return null;
  const whole = await res.blob();
  // asked for at its small size, the browser never holds the whole photograph as a drawing; one that does not take
  // the wish gives the whole one, which is then drawn small all the same
  const bmp = await createImageBitmap(whole, { resizeWidth: SMALL_WIDTH, resizeQuality: 'medium' }).catch(() => createImageBitmap(whole));
  try {
    if (!bmp.width || !bmp.height) return null;
    const width = Math.min(SMALL_WIDTH, bmp.width);
    const height = Math.max(1, Math.round((bmp.height * width) / bmp.width));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, width, height);
    // a photograph as JPEG; a picture that may be see-through keeps that
    const type = /png|gif|webp|svg/.test(w.mime ?? '') ? 'image/png' : 'image/jpeg';
    return await new Promise<Blob | null>((done) => canvas.toBlob((b) => done(b), type, 0.82));
  } finally {
    bmp.close?.();
  }
}

/** The browser's own store, by the file's hash. Without one (a private window) the pictures are made again per visit. */
export function browserStore(name = 'rkc-small-pictures'): Store | null {
  if (typeof indexedDB === 'undefined') return null;
  let opened: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opened ??= new Promise<IDBDatabase>((done, fail) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('small');
      req.onsuccess = () => done(req.result);
      req.onerror = () => fail(req.error);
    }));
  const run = <T,>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>) =>
    db().then((d) => new Promise<T>((done, fail) => {
      const req = work(d.transaction('small', mode).objectStore('small'));
      req.onsuccess = () => done(req.result);
      req.onerror = () => fail(req.error);
    }));
  return {
    get: (key) => run<unknown>('readonly', (s) => s.get(key)).then((v) => (v instanceof Blob ? v : null)),
    put: (key, blob) => run('readwrite', (s) => s.put(blob, key)).then(() => undefined),
  };
}

let page: SmallPictures | null = null;
export const pageSmallPictures = () => (page ??= createSmallPictures({ make: makeSmall, store: browserStore() }));

/** For a list of tiles: asks for the small pictures that are wanted and gives the address of each as it stands. */
export function useSmallPictures(wanted: Wanted[]): (w: Wanted) => string | null {
  const small = pageSmallPictures();
  const version = useSyncExternalStore(small.on, small.version, small.version);
  const mark = wanted.map((w) => w.hash).join(' ');
  useEffect(() => {
    for (const w of wanted) small.ask(w);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mark, small]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (w: Wanted) => small.of(w), [version, small]);
}
