import { describe, expect, it } from 'vitest';
import { knockAskLine, knockLine, knockWhere } from './knocks';

const k = { action: 'room' as const, status: 'waiting' as const, reason: null, from: 'guy', joined: [], org: 'Anjou', roomName: 'Memo by Anjou', convTitle: 'General' };

describe('a knock, in words', () => {
  it('says where it is for, as far as the owner said', () => {
    expect(knockWhere(k)).toBe('Anjou › Memo by Anjou › General');
    expect(knockWhere({ ...k, org: null, convTitle: null })).toBe('Memo by Anjou');
    expect(knockWhere({ ...k, org: null, roomName: null, convTitle: null })).toBe('An invitation');
  });
  it('says how it stands: waiting, refused with the reason, in', () => {
    expect(knockLine(k)).toMatch(/^Waiting for guy to let you in/);
    expect(knockLine({ ...k, from: null })).toMatch(/^Looking for the owner/);
    expect(knockLine({ ...k, status: 'refused', reason: 'guy said no' })).toBe('Not let in: guy said no.');
    expect(knockLine({ ...k, status: 'joined', joined: ['Memo by Anjou'] })).toBe("You're in: Memo by Anjou.");
  });
});

describe("the owner's knock card", () => {
  it('names the device and where it asks to go, with one stop at the end of the sentence', () => {
    expect(knockAskLine({ deviceName: "Jeff's laptop", room: 'PearDrive', convTitle: 'Why does sync stall?' })).toBe("From Jeff's laptop, to join PearDrive › Why does sync stall? Compare the device name with what they tell you.");
    expect(knockAskLine({ deviceName: 'x', room: 'Memo', convTitle: null })).toBe('From x, to join Memo. Compare the device name with what they tell you.');
  });
});
