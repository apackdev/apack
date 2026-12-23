import { createHash } from 'node:crypto';
import { DEV_SERVER_HOST } from '@apackdev/host/packs/dev-server';

/**
 * The content security policy of the app's page: what a window may run, draw, play and reach.
 *
 * **What no line here allows is refused, and every line says what needs it.** A script runs only if the app or a pack
 * shipped it as a file. The import map is the one script written in the page, and it is allowed by its hash, so a
 * script that a message, a note or a web page's title brought into the document is not.
 *
 * A built app's page is a file, and a file has no response to carry a header: its policy is a `<meta>`, ahead of all
 * it governs. The page the Vite server answers with carries a header. `vite.config.ts` writes both.
 *
 * `'self'` is the page's own origin: the server under `npm run dev`, and for a built app any file on the disk, since
 * Chromium gives files no narrower one.
 */
type Policy = Readonly<Record<string, readonly string[]>>;

const APP: Policy = {
  'default-src': ["'none'"],
  // The app's bundle, and pack frontends, which are modules served from the installed pack. A pack may ship a
  // WebAssembly module, which takes a word of its own that allows no script written as text
  'script-src': ["'self'", 'pack:', "'wasm-unsafe-eval'"],
  // Vue, Monaco and Tiptap write style attributes and add style elements while they run
  'style-src': ["'self'", 'pack:', "'unsafe-inline'"],
  // A picture in a message or a note is wherever its author found it. A site's icon, in the in-app browser, is wherever
  // the site keeps it, which is plain http for a server on this machine. `data:` and `blob:` are ones being attached
  'img-src': ["'self'", 'pack:', 'media:', 'data:', 'blob:', 'https:', 'http:'],
  // A bundler writes a small font into the stylesheet
  'font-src': ["'self'", 'pack:', 'data:'],
  // What a pack ships as data. And a picture is read back to be copied, and one pasted by its address fetched from it
  'connect-src': ['pack:', 'media:', 'data:', 'blob:', 'https:'],
  // The videos of notes and messages, and those on disk that the code surface plays
  'media-src': ['media:', 'local-file:'],
  // Monaco's language services
  'worker-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'none'"],
  'form-action': ["'none'"],
};

/** The dev servers of the app and of the packs being worked on, which listen on this machine alone */
const DEV_SERVERS = `http://${DEV_SERVER_HOST}:*`;

/**
 * What the development environment adds: source served as it is edited, and the sockets that say it was. Never part of
 * a packaged app, whose environment is not that one: on a user's machine, anything may be listening on a port.
 */
const DEVELOPMENT: Policy = {
  'script-src': [DEV_SERVERS],
  'style-src': [DEV_SERVERS],
  'font-src': [DEV_SERVERS],
  'connect-src': [DEV_SERVERS, `ws://${DEV_SERVER_HOST}:*`],
};

/** What only the Vite server's own page has */
const SERVED: Policy = {
  // The panel of Vue's devtools, which their Vite plugin serves
  'frame-src': ["'self'"],
  // Only a header can say this one, and only a page with an address can be framed
  'frame-ancestors': ["'none'"],
};

function write(...policies: readonly Policy[]): string {
  const names = new Set(policies.flatMap((policy) => Object.keys(policy)));
  return [...names].map((name) => [name, ...policies.flatMap((policy) => policy[name] ?? [])].join(' ')).join('; ');
}

/** Allows the import map, which a browser takes from the page and nowhere else, by exactly what it says */
const importMapScript = (importMap: string): Policy => ({
  'script-src': [`'sha256-${createHash('sha256').update(importMap).digest('base64')}'`],
});

/** The policy of a built app's page, for its `<meta>`. `development` is the one for a checkout's app under that environment */
export function builtPagePolicy(importMap: string, { development = false } = {}): string {
  return development ? write(APP, importMapScript(importMap), DEVELOPMENT) : write(APP, importMapScript(importMap));
}

/** The policy of the page the Vite server answers with, for the response's header */
export function servedPagePolicy(importMap: string): string {
  return write(APP, importMapScript(importMap), DEVELOPMENT, SERVED);
}
