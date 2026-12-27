import { describe, expect, it } from 'vitest';
import { asItIs, createSmallPictures, SMALL_ENOUGH, type Wanted } from './smallPictures';

const big = (hash: string): Wanted => ({ hash, url: `/api/file/${hash}/a.jpg`, size: 4_000_000, mime: 'image/jpeg' });
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('small pictures for tiles', () => {
  it('shows a small file, and one already in memory, as it is', () => {
    expect(asItIs({ hash: 'a', url: '/api/file/a/a.png', size: SMALL_ENOUGH - 1 })).toBe(true);
    expect(asItIs({ hash: 'a', url: 'data:image/png;base64,AAAA', size: 9_000_000 })).toBe(true);
    expect(asItIs(big('a'))).toBe(false);
  });

  it('opens one whole file at a time, and shows the glyph until its small picture is ready', async () => {
    let open = 0;
    let most = 0;
    const gates: Array<() => void> = [];
    const small = createSmallPictures({
      make: async () => {
        open += 1;
        most = Math.max(most, open);
        await new Promise<void>((r) => gates.push(r));
        open -= 1;
        return new Blob(['x']);
      },
      address: () => 'small:1',
    });
    const [a, b, c] = [big('a'), big('b'), big('c')];
    for (const w of [a, b, c, a]) small.ask(w);
    expect(small.of(a)).toBe(null);
    for (let i = 0; i < 3; i++) {
      await settle();
      gates[i]?.();
      await settle();
    }
    expect(most).toBe(1);
    expect(gates.length).toBe(3); // asked twice, made once
    expect([a, b, c].map((w) => small.of(w))).toEqual(['small:1', 'small:1', 'small:1']);
    expect(small.version()).toBe(3);
  });

  it('takes a kept one without opening the file, and keeps a new one', async () => {
    const kept = new Map<string, Blob>([['a:480', new Blob(['kept'])]]);
    let made = 0;
    const small = createSmallPictures({
      make: async () => { made += 1; return new Blob(['new']); },
      store: { get: async (k) => kept.get(k) ?? null, put: async (k, b) => void kept.set(k, b) },
      address: (b) => `small:${b.size}`,
    });
    small.ask(big('a'));
    small.ask(big('b'));
    await settle();
    await settle();
    expect(made).toBe(1);
    expect(small.of(big('a'))).toBe('small:4');
    expect(kept.has('b:480')).toBe(true);
  });

  it('shows the file itself when no small picture could be made', async () => {
    const small = createSmallPictures({ make: async () => { throw new Error('cannot read it'); }, address: () => 'small:1' });
    small.ask(big('a'));
    await settle();
    expect(small.of(big('a'))).toBe('/api/file/a/a.jpg');
  });
});
