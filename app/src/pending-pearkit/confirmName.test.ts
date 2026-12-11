import { describe, expect, it } from 'vitest';
import { sameName, typedSoFar } from './confirmName';

describe('a name typed to confirm an act', () => {
  it('is the same name whatever the capitals and the spaces', () => {
    expect(sameName('macbook pro 6', 'MacBook Pro 6')).toBe(true);
    expect(sameName('MacBookPro6', 'MacBook Pro 6')).toBe(true);
    expect(sameName('  MACBOOK-PRO 6 ', 'MacBook Pro 6')).toBe(true);
  });
  it('is not the same for another name, a part of it, or nothing', () => {
    expect(sameName('MacBook Pro', 'MacBook Pro 6')).toBe(false);
    expect(sameName('MacBook Pro 7', 'MacBook Pro 6')).toBe(false);
    expect(sameName('', 'MacBook Pro 6')).toBe(false);
    expect(sameName('', '')).toBe(false);
    expect(sameName('---', '...')).toBe(false);
  });
  it('says how far along the typing is', () => {
    expect(typedSoFar('', 'MacBook Pro 6')).toBe('empty');
    expect(typedSoFar('macb', 'MacBook Pro 6')).toBe('on the way');
    expect(typedSoFar('mac mini', 'MacBook Pro 6')).toBe('different');
    expect(typedSoFar('macbook pro 6', 'MacBook Pro 6')).toBe('same');
  });
});
