import { describe, expect, it } from 'vitest';
import { keyBody, keyEnds, keyShort } from './keyEnds';

const KEY = 'bip340:9c41d07be25a11f04b7d3e9a60c85f12d7a94e03b6c1587fe2a0d4396bc3e81f';

describe('a key shown by its two ends', () => {
  it('gives six characters from the start and six from the end', () => {
    expect(keyEnds(KEY)).toEqual({ start: '9c41d0', end: 'c3e81f' });
    expect(keyShort(KEY)).toBe('9c41d0…c3e81f');
  });
  it('takes four or eight when asked', () => {
    expect(keyShort(KEY, 4)).toBe('9c41…e81f');
    expect(keyShort(KEY, 8)).toBe('9c41d07b…6bc3e81f');
  });
  it('leaves the kind of key out, whatever it is', () => {
    expect(keyBody('ed25519:71f3a8c0')).toBe('71f3a8c0');
    expect(keyBody(' 71f3 a8c0 ')).toBe('71f3a8c0');
  });
  it('gives a short key whole: nothing is worth leaving out', () => {
    expect(keyEnds('bip340:aaaa')).toEqual({ start: 'aaaa', end: '' });
    expect(keyShort('bip340:0123456789abcd')).toBe('0123456789abcd');
    expect(keyShort('bip340:0123456789abcde')).toBe('012345…9abcde');
  });
  it('is empty for no key', () => {
    expect(keyShort(null)).toBe('');
    expect(keyShort(undefined)).toBe('');
  });
});
