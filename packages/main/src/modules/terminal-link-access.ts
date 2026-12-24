// What a program may open from a terminal: an address it printed, or one it declared with an OSC 8 hyperlink. It is
// whatever a program wrote, so it is untrusted whatever asked for it. The app's rule for what a window may open
// (`webUrlProblem`) lets only http and https through and governs every other door, so it isn't widened for the one scheme
// more that a terminal's link reaches: `mailto:`.
import { shell } from 'electron';
import { summarizeUrl } from '@apackdev/sdk/utils/pure';

/** The most text one link may hold. A longer one is refused rather than cut, since a cut link is a different link. */
export const MAX_TERMINAL_LINK_LENGTH = 8192;

/** A browser for web addresses, and the mail program. Any other scheme names a file or starts another app, at a program's word */
const OPENS = new Set(['http:', 'https:', 'mailto:']);

/** Why `url` does not open as a terminal's link, or `undefined` for one that does */
export function terminalLinkProblem(url: unknown): string | undefined {
  if (typeof url !== 'string') return 'it is not text';
  if (url.length > MAX_TERMINAL_LINK_LENGTH) return `it is longer than ${MAX_TERMINAL_LINK_LENGTH} characters`;
  const parsed = URL.parse(url);
  if (!parsed) return 'it is not a URL';
  if (!OPENS.has(parsed.protocol)) return `a terminal opens no ${parsed.protocol} link`;
  // "https://apple.com@evil.example" is a link to evil.example, read as one to apple.com
  if (parsed.username || parsed.password) return 'it carries credentials, which hide the host it opens';
  return undefined;
}

/** Opens `url` for a terminal's link, answering whether it was opened */
export async function openTerminalLink(url: unknown): Promise<boolean> {
  const problem = terminalLinkProblem(url);
  if (problem !== undefined) {
    // Never the query, which may carry a token
    const named = typeof url === 'string' ? summarizeUrl(url) : `a ${typeof url}`;
    console.warn(`[shell] Refused to open terminal link "${named}": ${problem}`);
    return false;
  }
  await shell.openExternal(url as string);
  return true;
}
