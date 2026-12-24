/**
 * The rules of the document viewer (DocumentViewer), apart from the component so they can be tested without a
 * page: which files can be read as words, how one is fetched (the start of it, when it is long) and what is said
 * when it cannot be.
 */

/**
 * How a file opens as a document: rendered Markdown, a web page shown as the page it is (its code one press away;
 * Guy, 2026-12-23: "open an HTML as its actual page, rather than as a block of code"), plain text in a fixed-width
 * face, or not at all.
 */
export type DocumentKind = 'markdown' | 'page' | 'text';

const MARKDOWN = new Set(['md', 'markdown', 'mdown', 'mdx']);
const PAGE = new Set(['html', 'htm']);
const TEXT = new Set([
  'txt', 'text', 'log', 'csv', 'tsv', 'json', 'jsonl', 'ndjson', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'xml', 'css', 'scss',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'java', 'kt', 'swift', 'sh', 'bash', 'zsh', 'sql',
  'diff', 'patch', 'srt', 'vtt', 'tex', 'plist', 'gradle', 'lua', 'php', 'pl', 'r', 'dart', 'vue', 'svelte',
]);
const TEXT_NAMES = new Set(['readme', 'license', 'licence', 'changelog', 'makefile', 'dockerfile', 'agents', 'authors', 'notice', 'todo']);
const TEXT_TYPES = new Set(['application/json', 'application/xml', 'application/x-yaml', 'application/yaml', 'application/toml', 'application/javascript', 'application/x-sh', 'application/x-ndjson', 'application/sql']);

/** What kind of document a file is, by its name first (a type is often a guess), then its type. `null`: not one. */
export function documentKindOf({ name, mime }: { name?: string | null; mime?: string | null }): DocumentKind | null {
  const base = String(name ?? '').split('/').pop()!.toLowerCase();
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1) : '';
  if (MARKDOWN.has(ext)) return 'markdown';
  if (PAGE.has(ext)) return 'page';
  if (TEXT.has(ext)) return 'text';
  if (!ext && TEXT_NAMES.has(base)) return 'text';
  const type = String(mime ?? '').toLowerCase().split(';')[0]!.trim();
  if (type === 'text/markdown' || type === 'text/x-markdown') return 'markdown';
  if (type === 'text/html') return 'page';
  if (type.startsWith('text/') || TEXT_TYPES.has(type)) return 'text';
  return null;
}

/** The most of a document that is fetched and drawn: a longer one shows its start, and says so. */
export const DOCUMENT_MAX_BYTES = 400_000;

/** A page is drawn only whole (half a page is a broken page): up to this much; a longer one opens as its code. */
export const PAGE_MAX_BYTES = 5_000_000;

/**
 * What a shared page may do. It is someone else's code, so it runs shut in: its own scripts and styles and what is
 * written into it (data: and blob:), and nothing from the network, so it cannot call this device's daemon, load a
 * tracker or send what it shows anywhere. The frame that holds it adds: no access to the app's page, no forms, no
 * pop-ups, no way out of its frame (DocumentViewer, `sandbox`).
 */
export const PAGE_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'";

/** The page as it is handed to its frame: its own words, under PAGE_POLICY (first in the document, so it binds all of it). */
export function pageSource(html: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1">${html}`;
}

export type DocumentText = {
  text: string;
  /** Only the start is here (`DOCUMENT_MAX_BYTES`). */
  cut: boolean;
};

/** The file is there but is not words (a zero byte in its first part): it has no place in a reader. */
export class NotTextError extends Error {
  constructor() {
    super('This file is not text.');
  }
}

type FetchLike = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer>; text(): Promise<string> }>;

/**
 * Fetch a document's words: the first `maxBytes` of it (asked for as a range; a server that sends everything is
 * cut here). Throws with words for a person when it cannot be read.
 */
export async function readDocument(url: string, { size, maxBytes = DOCUMENT_MAX_BYTES, fetchImpl = fetch as unknown as FetchLike, signal }: { size?: number | null; maxBytes?: number; fetchImpl?: FetchLike; signal?: AbortSignal } = {}): Promise<DocumentText> {
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchImpl(url, { headers: { Range: `bytes=0-${maxBytes - 1}` }, signal });
  } catch (e) {
    if ((e as { name?: string }).name === 'AbortError') throw e;
    throw new Error('Could not reach the file.');
  }
  if (!res.ok) throw new Error(documentFailure(res.status, await res.text().catch(() => '')));
  const all = new Uint8Array(await res.arrayBuffer());
  const bytes = all.byteLength > maxBytes ? all.subarray(0, maxBytes) : all;
  if (bytes.subarray(0, 4096).includes(0)) throw new NotTextError();
  const cut = all.byteLength > maxBytes || (size != null && size > bytes.byteLength);
  let text = new TextDecoder('utf-8').decode(bytes);
  // a cut can fall inside a letter: the half of one is not shown
  if (cut) text = text.replace(/�+$/, '');
  return { text: text.replace(/^﻿/, '').replace(/\r\n?/g, '\n'), cut };
}

/** The daemon's answers for a file it could not hand over, in words for a person. */
export function documentFailure(status: number, body = ''): string {
  const b = body.toLowerCase();
  if (b.includes('removed from this device')) return 'It was removed from this device. Download it again from the files page.';
  if (status === 410) return 'It was removed from this project by an admin.';
  if (status === 404) return 'It is not on this device, and nobody online has it right now.';
  return `Could not open it (${status}).`;
}
