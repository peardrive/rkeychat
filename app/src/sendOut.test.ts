/**
 * A file out of the app, through the device's own list (Guy, memo 2027-01-01T21-04-00: "these files, they're kind
 * of not even accessible on my phone basically because I can't take them anywhere else").
 */
import { describe, expect, it, vi } from 'vitest';
import { PRESS_AGAIN, canSendOut, sendOut } from './sendOut';

const takesFiles = { canShare: () => true, share: async () => {} };

describe('where a file can be sent out of the app', () => {
  it('in the phone app: when the app knows how', () => {
    expect(canSendOut({ rkcMobile: { shareFile: () => true } }, true)).toBe(true);
  });
  it('a phone app from before it knew offers nothing, whatever its web view says of itself', () => {
    expect(canSendOut({ rkcMobile: {}, navigator: takesFiles }, true)).toBe(false);
  });
  it("a page in a phone's browser: when the browser's list takes files", () => {
    expect(canSendOut({ navigator: takesFiles }, true)).toBe(true);
    expect(canSendOut({ navigator: { share: async () => {}, canShare: () => false } }, true)).toBe(false);
    expect(canSendOut({ navigator: {} }, true)).toBe(false);
  });
  it('a computer has "Save a copy" instead', () => {
    expect(canSendOut({ navigator: takesFiles }, false)).toBe(false);
  });
});

describe("the browser's list", () => {
  const file = { url: 'data:text/plain,hello', name: 'hello.txt', mime: 'text/plain' };
  it('is given the file under its own name', async () => {
    const share = vi.fn(async (_: { files: File[] }) => {});
    await sendOut(file, { navigator: { share } });
    const sent = share.mock.calls[0]![0].files[0]!;
    expect([sent.name, sent.type, await sent.text()]).toEqual(['hello.txt', 'text/plain', 'hello']);
  });
  it('closed without a choice is not a failure', async () => {
    await expect(sendOut(file, { navigator: { share: async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); } } })).resolves.toBeUndefined();
  });
  it('refused because the press ran out: the file is kept, and the second press opens the list at once', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch');
    const late = { navigator: { share: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } } };
    await expect(sendOut(file, late)).rejects.toThrow(PRESS_AGAIN);
    const before = fetched.mock.calls.length;
    const share = vi.fn(async (_: { files: File[] }) => {});
    await sendOut(file, { navigator: { share } });
    expect(fetched.mock.calls.length).toBe(before); // not read a second time
    expect(share.mock.calls[0]![0].files[0]!.name).toBe('hello.txt');
    fetched.mockRestore();
  });
});
