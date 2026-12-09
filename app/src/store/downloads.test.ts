import { describe, expect, it } from 'vitest';
import { DOWNLOAD_MODES, DOWNLOAD_SIZES, downloadsBlurb, downloadsHint, sizeLabel } from './downloads';
import { waitingState } from '../files';
import { attachmentOf } from './mapping';

const MB = 1024 * 1024;

describe('what comes down by itself (2026-12-09: "touch above a size ... it should be a setting")', () => {
  it('offers three ways and four sizes', () => {
    expect(DOWNLOAD_MODES.map((m) => m.value)).toEqual(['all', 'size', 'touch']);
    expect(DOWNLOAD_SIZES.map((s) => s.label)).toEqual(['10 MB', '50 MB', '200 MB', '1 GB']);
    expect(DOWNLOAD_SIZES[1]!.value).toBe(String(50 * MB));
  });

  it('writes a size as a person reads it', () => {
    expect(sizeLabel(50 * MB)).toBe('50 MB');
    expect(sizeLabel(1024 * MB)).toBe('1 GB');
    expect(sizeLabel(1536 * 1024)).toBe('1.5 MB');
  });

  it('says what the choice means', () => {
    expect(downloadsBlurb(null)).toBe('what comes to this device by itself');
    expect(downloadsBlurb({ mode: 'all', most: 50 * MB })).toBe('everything comes by itself');
    expect(downloadsBlurb({ mode: 'size', most: 200 * MB })).toBe('by itself up to 200 MB');
    expect(downloadsBlurb({ mode: 'touch', most: 50 * MB })).toBe('only what you touch');
    expect(downloadsHint({ mode: 'size', most: 50 * MB })).toContain('up to 50 MB');
    expect(downloadsHint({ mode: 'touch', most: 50 * MB })).toContain('until you touch it');
  });
});

describe('a file that waits for a touch, in a conversation', () => {
  const film = { hash: 'a'.repeat(32), kind: 'file' as const, name: 'film.mov', mime: 'video/quicktime', size: 300 * MB, waits: true };

  it('is away until touched, coming while it is asked for, and nothing special once it is here', () => {
    expect(waitingState(film)).toBe('away');
    expect(waitingState(film, { asked: true })).toBe('fetching');
    expect(waitingState(film, { arrived: true })).toBeUndefined();
    expect(waitingState({ ...film, waits: false })).toBeUndefined();
    // a voice memo is not a file of the room: it never waits
    expect(waitingState({ waits: true })).toBeUndefined();
  });

  it('has nothing to draw or open while it waits, so drawing the message does not pull it down', () => {
    const waiting = attachmentOf(film, 'feed', 'away');
    expect(waiting).toMatchObject({ id: film.hash, name: 'film.mov', size: 300 * MB, kind: 'video', state: 'away' });
    expect(waiting.url).toBeUndefined();
    expect(waiting.thumbnail).toBeUndefined();
    const here = attachmentOf(film, 'feed');
    expect(here.url).toContain('/api/file/');
    expect(here.state).toBeUndefined();
  });
});
