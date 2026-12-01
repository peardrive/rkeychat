/** The document viewer's rules: which files are read as words, how much of one, and what is said when it fails. */
import { describe, expect, it } from 'vitest';
import { DOCUMENT_MAX_BYTES, NotTextError, documentFailure, documentKindOf, readDocument } from './document';

const answer = (body: string | Uint8Array, status = 200) => {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  return { ok: status >= 200 && status < 300, status, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, text: async () => new TextDecoder().decode(bytes) };
};

describe('which files open as a document', () => {
  it('Markdown by its name, whatever type it was given', () => {
    expect(documentKindOf({ name: 'app-spaces-standard.md', mime: 'application/octet-stream' })).toBe('markdown');
    expect(documentKindOf({ name: 'NOTES.MARKDOWN' })).toBe('markdown');
    expect(documentKindOf({ name: 'note', mime: 'text/markdown; charset=utf-8' })).toBe('markdown');
  });
  it('text, code and logs as plain text', () => {
    for (const name of ['sync-trace.log', 'speeds.csv', 'package.json', 'room.js', 'notes.txt', 'config.yaml', 'README', 'Makefile']) expect(documentKindOf({ name })).toBe('text');
    expect(documentKindOf({ name: 'x', mime: 'text/plain' })).toBe('text');
    expect(documentKindOf({ name: 'x', mime: 'application/json' })).toBe('text');
  });
  it('nothing else: pictures, film, archives and a pdf are not words', () => {
    for (const [name, mime] of [['a.png', 'image/png'], ['a.mp4', 'video/mp4'], ['a.zip', 'application/zip'], ['a.pdf', 'application/pdf'], ['.gitignore', undefined], ['noext', undefined]] as const) expect(documentKindOf({ name, mime })).toBeNull();
  });
});

describe('reading a document', () => {
  it('asks for the start of the file and gives its words', async () => {
    const asked: Record<string, string>[] = [];
    const doc = await readDocument('/api/file/abc/plan.md', { fetchImpl: async (_u, init) => { asked.push(init?.headers ?? {}); return answer('﻿# Plan\r\n\r\ncafé\r\n'); } });
    expect(doc).toEqual({ text: '# Plan\n\ncafé\n', cut: false });
    expect(asked[0]?.Range).toBe(`bytes=0-${DOCUMENT_MAX_BYTES - 1}`);
  });
  it('shows the start of a long one and says it is cut, never half a letter', async () => {
    // the server ignored the range: everything came
    const long = await readDocument('x', { maxBytes: 5, fetchImpl: async () => answer('abcdé-more') });
    expect(long).toEqual({ text: 'abcd', cut: true });
    // the server sent the range: the size says there is more
    const ranged = await readDocument('x', { maxBytes: 4, size: 900, fetchImpl: async () => answer('abcd', 206) });
    expect(ranged).toEqual({ text: 'abcd', cut: true });
    expect((await readDocument('x', { size: 4, fetchImpl: async () => answer('abcd') })).cut).toBe(false);
  });
  it('refuses a file that is not words', async () => {
    await expect(readDocument('x', { fetchImpl: async () => answer(new Uint8Array([80, 75, 3, 4, 0, 0, 1])) })).rejects.toBeInstanceOf(NotTextError);
  });
  it('says why in a person\'s words', async () => {
    await expect(readDocument('x', { fetchImpl: async () => answer('removed from this device', 404) })).rejects.toThrow(/removed from this device\. Download it again/);
    await expect(readDocument('x', { fetchImpl: async () => answer('', 404) })).rejects.toThrow(/nobody online has it/);
    await expect(readDocument('x', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })).rejects.toThrow('Could not reach the file.');
    expect(documentFailure(410)).toMatch(/by an admin/);
    expect(documentFailure(500)).toBe('Could not open it (500).');
  });
});
