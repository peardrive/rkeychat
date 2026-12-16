/**
 * Addresses written in a message, found and made into links.
 *
 * A chat message is plain words far more often than Markdown: an address is pasted as it is, never written as
 * `[words](address)`. The Markdown reader (MarkdownText, `markdown.ts`) knows only the second form, so a pasted
 * address showed as dead text (heard 2026-12-11: "if there's a link ... like this x.com link right at the top, I
 * want to be able to click on it, tap on it, and open it in a browser").
 *
 * `linkify` rewrites the words before they are read as Markdown: each bare address becomes `[address](address)`.
 * Nothing inside code (a fenced block, a `code span`) is touched, nor a link already written as Markdown. An address
 * of the space kind (`pearcore://…`) is a long line of letters nobody reads: it is shown as two words, and the
 * message row draws it as a block below (`LinkBlock`).
 *
 * Staged here until it moves into PearKit, where it belongs inside `parseInline` (one more inline rule, no rewrite).
 */

/** An address that opens in a browser. */
export const isWebLink = (s: unknown): s is string => typeof s === 'string' && /^https?:\/\/\S+$/i.test(s);
/** An address of a space: an invitation, a device's code, any pearcore space. */
export const isSpaceLink = (s: unknown): s is string => typeof s === 'string' && /^pearcore:\/\/\S+$/i.test(s);

/** What a space's address is shown as inside the words. */
export const SPACE_LINK_WORDS = 'pearcore link';

export interface FoundLink {
  href: string;
  kind: 'web' | 'space';
  /** Where it stands in the text. */
  start: number;
  end: number;
}

const START = /^(?:https?|pearcore):\/\//i;
// what may stand in an address; it ends at a space, a quote mark, an angle bracket or a backtick
const BODY = /^[^\s<>"`]+/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const MD_LINK = /^\[[^\]]*\]\([^)\s]+\)/;

/** The address without the sentence's own punctuation after it: "see https://a.b/c." ends at "c". */
function trimmed(raw: string): string {
  let s = raw;
  for (;;) {
    const last = s[s.length - 1];
    if (!last) break;
    if (/[.,;:!?'*_~]/.test(last)) s = s.slice(0, -1);
    // a closing bracket belongs to the address only when the address opened it (a Wikipedia title)
    else if (last === ')' && count(s, ')') > count(s, '(')) s = s.slice(0, -1);
    else if (last === ']' && count(s, ']') > count(s, '[')) s = s.slice(0, -1);
    else break;
  }
  return s;
}
const count = (s: string, c: string) => s.split(c).length - 1;

/** Every bare address in the words, in order. Code and links already written as Markdown are passed over. */
export function findLinks(text: string): FoundLink[] {
  const found: FoundLink[] = [];
  let at = 0;
  let fence: string | null = null;
  for (const line of String(text ?? '').split('\n')) {
    const f = FENCE.exec(line);
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length && !line.trim().slice(f[1]!.length).trim()) fence = null;
    } else if (f) {
      fence = f[1]!;
    } else {
      inLine(line, at, found);
    }
    at += line.length + 1;
  }
  return found;
}

function inLine(line: string, offset: number, found: FoundLink[]) {
  let i = 0;
  while (i < line.length) {
    const c = line[i]!;
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '`') {
      const end = line.indexOf('`', i + 1);
      if (end > i) {
        i = end + 1;
        continue;
      }
    }
    if (c === '[') {
      const m = MD_LINK.exec(line.slice(i));
      if (m) {
        i += m[0].length;
        continue;
      }
    }
    if ((c === 'h' || c === 'H' || c === 'p' || c === 'P') && !/[\w/]/.test(line[i - 1] ?? '') && START.test(line.slice(i, i + 12))) {
      const href = trimmed(BODY.exec(line.slice(i))![0]);
      // "https://" alone is not an address
      if (href.replace(START, '').length) {
        found.push({ href, kind: /^pearcore:/i.test(href) ? 'space' : 'web', start: offset + i, end: offset + i + href.length });
        i += href.length;
        continue;
      }
    }
    i++;
  }
}

// the Markdown reader ends a link's address at ")" and its words at "]"
const forHref = (href: string) => href.replace(/\(/g, '%28').replace(/\)/g, '%29');
const forWords = (href: string) => href.replace(/\]/g, '%5D').replace(/([\\`*_[])/g, '\\$1');

/**
 * The words with every bare web address written as a Markdown link, and every space address as its two words. PearKit
 * 0.4.0's Markdown opens only web, mail and phone links (`safeHref`), so a space's address is not a link in the words:
 * its block under them (LinkBlock) is what a tap takes, and asks before it joins. Words without one come back as they are.
 */
export function linkify(text: string): string {
  const links = findLinks(text);
  if (!links.length) return text;
  let out = '';
  let at = 0;
  for (const l of links) {
    out += text.slice(at, l.start);
    out += l.kind === 'space' ? SPACE_LINK_WORDS : `[${forWords(l.href)}](${forHref(l.href)})`;
    at = l.end;
  }
  return out + text.slice(at);
}

/** The addresses of spaces in the words, each once, in order: what the row draws as blocks. */
export function spaceLinks(text: string): string[] {
  return [...new Set(findLinks(text).filter((l) => l.kind === 'space').map((l) => l.href))];
}

/**
 * The words for a one-line preview (a list's last message, a title made from the first words): a space's address is
 * a long line of letters and a thing to keep, so the preview says the two words instead. Web addresses stay.
 */
export function previewWords(text: string): string {
  const links = findLinks(text).filter((l) => l.kind === 'space');
  if (!links.length) return text;
  let out = '';
  let at = 0;
  for (const l of links) {
    out += text.slice(at, l.start) + SPACE_LINK_WORDS;
    at = l.end;
  }
  return out + text.slice(at);
}
