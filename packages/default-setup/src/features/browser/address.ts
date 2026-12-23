// The address of a page: what someone typed for it, as it is shown, and which addresses are of one page. Both halves of
// the feature read this.

/** Answered by this machine or its network, which seldom has a certificate */
const LOCAL = /^(localhost|\d+(\.\d+){3}|\[[\da-f:.]+\]|.+\.(localhost|local|test))$/i;

/** The page for what was typed: where it says, when it reads as an address, and otherwise a search for it */
export function addressOf(typed: string): string {
  const text = typed.trim();
  if (/^([a-z][a-z\d+.-]*:\/\/|(about|data|view-source):)/i.test(text)) return text;
  const [host] = text.split(/[/?#]/, 1);
  const name = host.replace(/:\d+$/, '');
  const url = `${LOCAL.test(name) ? 'http' : 'https'}://${text}`;
  const isAddress = !/\s/.test(text) && (LOCAL.test(name) || /[^.]\.[^.]/.test(name)) && URL.canParse(url);
  return isAddress ? url : `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

/** An address as it is read: `https://www.example.com/a` is example.com/a */
export const shownAddress = (url: string): string => url.replace(/^https?:\/\/(www\.)?/i, '');

/** Whether an address leads anywhere again. One of a page that another page made up doesn't, nor does an empty tab's. */
export const isLasting = (url: string): boolean => url !== '' && !/^(about|data|blob):/i.test(url);

/** What the addresses of one page have in common: `www.` and a slash at the end make no other page of it */
export function pageKey(url: string): string {
  const parsed = URL.parse(url);
  if (!parsed) return url.toLowerCase();
  return `${parsed.protocol}//${parsed.host.replace(/^www\./, '')}${parsed.pathname.replace(/\/$/, '')}${parsed.search}${parsed.hash}`;
}

/** What of a page's address is left after what was typed, for the address bar to write behind it */
export function completionOf(typed: string, url: string): string {
  const address = shownAddress(url);
  return typed !== '' && address.toLowerCase().startsWith(typed.toLowerCase()) ? address.slice(typed.length) : '';
}
