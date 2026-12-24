// What opens when a terminal's link is followed. A link is what a program printed, so what is asked here is that an
// address reaches the browser or the mail program, and that nothing else reaches the system at a program's word.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetElectronStub, shell } from './electron-stub.ts';
import { MAX_TERMINAL_LINK_LENGTH, openTerminalLink } from '../src/modules/terminal-link-access.ts';

beforeEach(() => {
  resetElectronStub();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const longest = `https://example.com/${'a'.repeat(MAX_TERMINAL_LINK_LENGTH - 'https://example.com/'.length)}`;

describe("a terminal's link", () => {
  it.each(['http://localhost:5173/', 'https://example.com/docs?q=1', 'mailto:someone@example.com', longest])('opens as %s', async (url) => {
    expect(await openTerminalLink(url)).toBe(true);
    expect(shell.opened).toEqual([url]);
  });

  it.each([
    ['a file of this machine', 'file:///etc/passwd', /no file: link/],
    ['a file of another', 'file://fileserver/share/report.pdf', /no file: link/],
    ['another app', 'vscode://file/work/app.ts:3', /no vscode: link/],
    ['code', 'javascript:alert(1)', /no javascript: link/],
    ['a page made of the link itself', 'data:text/html,<b>x</b>', /no data: link/],
    ['an address that hides its host', 'https://apple.com@evil.example/keys', /credentials/],
    ['an address with a password', 'https://user:secret@example.com/', /credentials/],
    ['one longer than a link may be, which would be another link once it was cut', `${longest}a`, /longer than/],
    ['no address', 'not a link at all', /not a URL/],
    ['no text', { href: 'https://example.com' }, /not text/],
    ['nothing', undefined, /not text/],
  ])('is refused as %s, and says why in the log', async (_what, url, why) => {
    expect(await openTerminalLink(url)).toBe(false);
    expect(shell.opened).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringMatching(why));
  });

  it('is named in the log without its query, which may carry a token', async () => {
    await openTerminalLink('ftp://example.com/file?token=secret');
    expect(vi.mocked(console.warn).mock.calls.join()).toContain('example.com');
    expect(vi.mocked(console.warn).mock.calls.join()).not.toContain('secret');
  });
});
