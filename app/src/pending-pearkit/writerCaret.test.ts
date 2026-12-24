import { describe, expect, it } from 'vitest';
import { caretShift } from './writerCaret';

// the real field: lines of 21, 14 over the words, the buttons (48) and the fade (14) under them
const field = { line: 21, height: 14 + 6 * 21 + 62, top: 14, bottom: 62 };

describe('caretShift', () => {
  it('leaves a line that is wholly in the clear part', () => {
    expect(caretShift({ ...field, y: 14 })).toBe(0);
    expect(caretShift({ ...field, y: 14 + 5 * 21 })).toBe(0);
  });
  it('lifts a line that a browser left at the bottom edge, behind the buttons', () => {
    // the cursor brought to the box's edge: the line ends where the box ends
    expect(caretShift({ ...field, y: field.height - 21 })).toBe(62);
  });
  it('lifts a new line by one line', () => {
    expect(caretShift({ ...field, y: 14 + 6 * 21 })).toBe(21);
  });
  it('lifts a line that is only in the fade', () => {
    expect(caretShift({ ...field, y: 14 + 5 * 21 + 8 })).toBe(8);
  });
  it('brings a line down from over the top', () => {
    expect(caretShift({ ...field, y: -30 })).toBe(-44);
  });
  it('takes no notice of half a pixel', () => {
    expect(caretShift({ ...field, y: 14 + 5 * 21 + 0.4 })).toBe(0);
    expect(caretShift({ ...field, y: 13.6 })).toBe(0);
  });
});
