/**
 * Guy, 2026-12-04: an 8-minute note did not save and was gone. The recording now goes to the daemon as it is (any
 * length), a daemon without that route gets it the old way, and a note that cannot be saved is downloaded instead.
 */
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type Api } from './api';
import { OLD_DAEMON_NOTE_BYTES, keepLocally, onNoteSaveFailed, saveNote } from './debugNotes';

vi.mock('pearkit', () => ({ createDebugNotes: () => ({}) }));

const blob = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'audio/webm' });
const note = (b: Blob | null) => ({ id: 'n1', blob: b, type: b?.type ?? null, steps: [{ t: 0 }], meta: { seconds: 480 } });
const fakeApi = (audio: (id: string, b: Blob) => Promise<unknown>) => {
  const calls: Record<string, unknown>[] = [];
  const api = {
    debugSaveNoteAudio: vi.fn(audio),
    debugSaveNote: vi.fn(async (b: Record<string, unknown>) => { calls.push(b); return { id: 'n1' }; }),
  } as unknown as Api;
  return { api, calls };
};

describe('saving a debug note', () => {
  it('streams a long recording as it is, then sends the steps without it', async () => {
    const { api, calls } = fakeApi(async () => ({ id: 'n1', file: 'note.webm', bytes: 1 }));
    const big = blob(12 * 1024 * 1024);
    await saveNote(note(big), api);
    expect(api.debugSaveNoteAudio).toHaveBeenCalledWith('n1', big);
    expect(calls).toEqual([expect.objectContaining({ id: 'n1', audio: null, audioFile: true, trace: [{ t: 0 }] })]);
  });

  it('gives a daemon without the route (404) the audio inside the JSON, as before', async () => {
    const { api, calls } = fakeApi(async () => { throw new ApiError(404, 'no route'); });
    await saveNote(note(blob(10)), api);
    expect(calls[0].audio).toBe(btoa(String.fromCharCode(...new Uint8Array(10))));
    expect(calls[0].audioFile).toBeUndefined();
  });

  it('a note it cannot save is downloaded on this device, and the error says so', async () => {
    const { api } = fakeApi(async () => { throw new ApiError(404, 'no route'); });
    const clicked: string[] = [];
    const doc = { createElement: () => ({ click() { clicked.push(this.download); }, remove() {}, href: '', download: '' }), body: { appendChild() {} } } as unknown as Document;
    (globalThis as { document?: Document }).document = doc;
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => {};
    const heard: string[] = [];
    const off = onNoteSaveFailed((m) => heard.push(m));
    await expect(saveNote(note(blob(OLD_DAEMON_NOTE_BYTES + 1)), api)).rejects.toThrow(/Nothing is lost: it was downloaded as debug-note-n1\.webm and debug-note-n1\.json/);
    expect(clicked).toEqual(['debug-note-n1.webm', 'debug-note-n1.json']);
    expect(heard).toHaveLength(1);
    off();
    expect(keepLocally(note(null), doc)).toEqual(['debug-note-n1.json']);
    delete (globalThis as { document?: Document }).document;
  });
});
