// What is typed in the address bar, and which addresses are of one page
import { describe, expect, it } from 'vitest';
import { addressOf, completionOf, isLasting, pageKey } from '#features/browser/address.ts';

const search = (words: string) => `https://www.google.com/search?q=${words}`;

describe('what is typed in the address bar', () => {
  it.each([
    ['example.com', 'https://example.com'],
    ['  example.com/a?b=c#d ', 'https://example.com/a?b=c#d'],
    ['https://example.com/a b', 'https://example.com/a b'],
    ['about:blank', 'about:blank'],
    // This machine and its network answer without a certificate
    ['localhost:5173/app', 'http://localhost:5173/app'],
    ['localhost', 'http://localhost'],
    ['127.0.0.1:8080', 'http://127.0.0.1:8080'],
    ['[::1]:3000', 'http://[::1]:3000'],
    ['printer.local', 'http://printer.local'],
    ['shop.example.com:8443', 'https://shop.example.com:8443'],
  ])('goes to %s', (typed, url) => {
    expect(addressOf(typed)).toBe(url);
  });

  it.each([
    ['elephants', 'elephants'],
    ['node.js streams', 'node.js%20streams'],
    ['note: buy milk', 'note%3A%20buy%20milk'],
    ['and/or', 'and%2For'],
    ['src/index.ts', 'src%2Findex.ts'],
    ['...', '...'],
  ])('searches for %s', (typed, words) => {
    expect(addressOf(typed)).toBe(search(words));
  });

  it('is completed by an address that begins with it, whatever its case', () => {
    expect(completionOf('exa', 'https://www.example.com/a')).toBe('mple.com/a');
    expect(completionOf('EXA', 'https://example.com')).toBe('mple.com');
    expect(completionOf('ample', 'https://example.com')).toBe('');
    expect(completionOf('', 'https://example.com')).toBe('');
  });
});

describe('the addresses of one page', () => {
  it('differ by www. and a slash at the end, and by nothing else', () => {
    const page = pageKey('https://www.example.com/a/?q=1#part');
    expect(pageKey('https://example.com/a?q=1#part')).toBe(page);
    for (const other of [
      'http://example.com/a?q=1#part',
      'https://example.com/a?q=2#part',
      'https://example.com/a?q=1',
      'https://example.com/A?q=1#part',
    ]) {
      expect(pageKey(other), other).not.toBe(page);
    }
    expect(pageKey('http://localhost:3000/')).not.toBe(pageKey('http://localhost:5173/'));
  });

  it('lead somewhere again, unlike what a page or an empty tab made up', () => {
    expect(['https://example.com', 'http://localhost:3000', 'file:///a.html'].every(isLasting)).toBe(true);
    expect(['', 'about:blank', 'data:text/html,hi', 'blob:https://example.com/1'].some(isLasting)).toBe(false);
  });
});
