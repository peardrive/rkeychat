/** Addresses in a message: which words become links, and which are left alone. */
import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkdown } from 'pearkit';
import { SPACE_LINK_WORDS, findLinks, isSpaceLink, isWebLink, linkify, previewWords, spaceLinks } from './links';

const hrefs = (text: string) => findLinks(text).map((l) => l.href);
/** What the Markdown reader makes of the rewritten words: the links it draws, as [words, address]. */
const drawn = (text: string) => {
  const links: [string, string][] = [];
  const walk = (nodes: ReturnType<typeof parseInline>) => {
    for (const n of nodes) {
      if (n.type === 'link') links.push([n.children.map((c) => (c.type === 'text' ? c.text : '')).join(''), n.href]);
      else if ('children' in n) walk(n.children);
    }
  };
  walk(parseInline(linkify(text)));
  return links;
};

describe('a bare address becomes a link', () => {
  it('the address alone, and in the middle of a sentence', () => {
    expect(drawn('https://x.com/guyswann/status/1997')).toEqual([['https://x.com/guyswann/status/1997', 'https://x.com/guyswann/status/1997']]);
    expect(drawn('look at http://example.org/a?b=1&c=2 when you can')).toEqual([['http://example.org/a?b=1&c=2', 'http://example.org/a?b=1&c=2']]);
  });

  it("the sentence's own punctuation is not part of it", () => {
    expect(hrefs('Read https://example.org/page.')).toEqual(['https://example.org/page']);
    expect(hrefs('(see https://example.org/page)')).toEqual(['https://example.org/page']);
    expect(hrefs('Is it https://example.org/page?')).toEqual(['https://example.org/page']);
    expect(hrefs('**https://example.org/page**')).toEqual(['https://example.org/page']);
  });

  it('a bracket the address opened stays in it, and still reads as one link', () => {
    const wiki = 'https://en.wikipedia.org/wiki/Pear_(fruit)';
    expect(hrefs(`${wiki}.`)).toEqual([wiki]);
    expect(drawn(wiki)).toEqual([[wiki, 'https://en.wikipedia.org/wiki/Pear_%28fruit%29']]);
  });

  it('underscores and stars in an address are shown, not read as formatting', () => {
    expect(drawn('https://example.org/a_b_c/*x*')[0]![0]).toBe('https://example.org/a_b_c/*x');
    expect(drawn('https://example.org/my_file_name.txt')[0]![0]).toBe('https://example.org/my_file_name.txt');
  });

  it('two addresses in one message', () => {
    expect(hrefs('https://a.example/1 and https://b.example/2')).toEqual(['https://a.example/1', 'https://b.example/2']);
  });

  it('says where each one stands', () => {
    const text = 'go to https://a.example/1 now';
    const [l] = findLinks(text);
    expect(text.slice(l!.start, l!.end)).toBe('https://a.example/1');
  });
});

describe('what is left alone', () => {
  it('words with no address come back as they are', () => {
    const text = 'no link here, only a file.txt and an e-mail guy@example.org';
    expect(linkify(text)).toBe(text);
  });

  it('a link already written as Markdown', () => {
    const text = 'the [docs](https://example.org/docs) are there';
    expect(linkify(text)).toBe(text);
  });

  it('code: a span and a fenced block keep the exact letters', () => {
    const text = 'run `curl https://example.org/x` or\n```bash\ncurl https://example.org/y\n```\nthen https://example.org/z';
    expect(hrefs(text)).toEqual(['https://example.org/z']);
    const blocks = parseMarkdown(linkify(text));
    expect(blocks.find((b) => b.type === 'code')).toMatchObject({ text: 'curl https://example.org/y' });
  });

  it('a fence that never closes: nothing after it is touched', () => {
    expect(hrefs('```\nhttps://example.org/a\nhttps://example.org/b')).toEqual([]);
  });

  it('an address inside a longer word, and a scheme with nothing after it', () => {
    expect(hrefs('nothttps://example.org')).toEqual([]);
    expect(hrefs('the prefix is https:// and that is all')).toEqual([]);
  });
});

describe("a space's address", () => {
  const link = 'pearcore://3mJr7AoUXx2WqdKKabcKKdefKK';

  it('is told from a web address', () => {
    expect(isSpaceLink(link)).toBe(true);
    expect(isWebLink(link)).toBe(false);
    expect(isWebLink('https://x.com/a')).toBe(true);
    expect(isSpaceLink('https://x.com/a')).toBe(false);
  });

  it('is shown as two words, the address kept whole for the block under them (not a link in the words)', () => {
    expect(linkify(`join us: ${link}`)).toBe(`join us: ${SPACE_LINK_WORDS}`);
    expect(drawn(`join us: ${link}`)).toEqual([]);
    expect(spaceLinks(`join us: ${link}`)).toEqual([link]);
  });

  it('is listed once for the block below the words, however often it was pasted', () => {
    expect(spaceLinks(`${link}\n\nhttps://x.com/a\n\n${link}.`)).toEqual([link]);
    expect(spaceLinks('nothing here')).toEqual([]);
  });

  it('is two words in a one-line preview; a web address stays', () => {
    expect(previewWords(`the invitation: ${link} and https://x.com/a`)).toBe('the invitation: pearcore link and https://x.com/a');
    expect(previewWords('plain words')).toBe('plain words');
  });
});
