/**
 * Whether a URL is one this app may open, and how to name it in a log line.
 *
 * **Two doors open a link and both are reached by untrusted text** — a page the user pasted into, a model's
 * answer, a pack's UI. The system browser is one (`openExternalUrl`, `@app/main`); a tab inside the app is
 * the other (`openLink`, `@apackdev/sdk/fe`). So the rule lives here, in the one module both can reach: beside
 * either of them, the other would open what it refuses.
 *
 * It is not a list of approved sites: the app opens links people wrote, in pages, chats, terminals and
 * packs' UIs, and such a list would either block what they open or grow until it approves everything.
 *
 * @see https://www.electronjs.org/docs/latest/tutorial/security#14-do-not-use-openexternal-with-untrusted-content
 */

/** Schemes a web view or a browser opens. Anything else reaches another program: a mail client, a handler */
const WEB_SCHEMES = new Set(['http:', 'https:']);

/**
 * Why `url` is not a web link this app may open, or `undefined` when it is.
 *
 * `http:` stays allowed beside `https:` because the terminal links what a dev server prints, and that is the
 * address it prints.
 */
export function webUrlProblem(url: string): string | undefined {
  const parsed = URL.parse(url);
  if (!parsed) return 'it is not a URL';
  if (!WEB_SCHEMES.has(parsed.protocol)) return `its scheme is ${parsed.protocol}, and only http and https open as a link`;
  // "https://apple.com@evil.example" is a link to evil.example, read as one to apple.com
  if (parsed.username || parsed.password) return 'it carries credentials, which hide the host it opens';
  return undefined;
}

/** A URL as a log line names it: its origin and path, without a query that may carry a token */
export function summarizeUrl(url: string): string {
  const parsed = URL.parse(url);
  return parsed ? `${parsed.origin}${parsed.pathname}` : url.slice(0, 80);
}
