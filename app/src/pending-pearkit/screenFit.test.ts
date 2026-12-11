import { describe, expect, it } from 'vitest';
import { fitRoom, type ScreenEdges } from './screenFit';

const phone: ScreenEdges = { top: 62, bottom: 34, keyboard: 0, height: 874, offset: 0, visible: 874 };

describe('where a window may stand', () => {
  it('stays under the top zone and above the home bar', () => {
    const r = fitRoom(phone);
    expect(r.padTop).toBe(74);
    expect(r.padBottom).toBe(46);
    expect(r.maxHeight).toBe(874 - 74 - 46);
    expect(r.typing).toBe(false);
  });

  it('stands in what the keyboard leaves, and the home bar under the keyboard is not kept twice', () => {
    const r = fitRoom({ ...phone, keyboard: 336, visible: 538 });
    expect(r.typing).toBe(true);
    expect(r.frame).toBe(538);
    expect(r.padBottom).toBe(12);
    expect(r.top + r.padTop + r.maxHeight + r.padBottom).toBe(538);
  });

  it('follows a visible part that starts lower than the page', () => {
    const r = fitRoom({ top: 0, bottom: 0, keyboard: 0, height: 812, offset: 56, visible: 700 });
    expect(r.top).toBe(56);
    expect(r.frame).toBe(700);
    expect(r.padTop).toBe(12);
  });

  it('does not keep the top zone twice when the visible part already starts under it', () => {
    expect(fitRoom({ ...phone, offset: 62, visible: 812 }).padTop).toBe(12);
    expect(fitRoom({ ...phone, offset: 20, visible: 854 }).padTop).toBe(42 + 12);
  });

  it('takes a browser bar moving as no keyboard', () => {
    expect(fitRoom({ ...phone, keyboard: 50, visible: 824 }).typing).toBe(false);
  });

  it('is never squeezed to nothing, and is plain on a desktop', () => {
    expect(fitRoom({ top: 0, bottom: 0, keyboard: 200, height: 260, offset: 0, visible: 60 }).maxHeight).toBe(200);
    expect(fitRoom({ top: 0, bottom: 0, keyboard: 0, height: 900, offset: 0, visible: 900 }, { gap: 24 })).toMatchObject({ top: 0, padTop: 24, padBottom: 24, maxHeight: 852 });
  });
});
