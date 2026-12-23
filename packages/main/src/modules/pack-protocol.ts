import { extname, join } from 'node:path';
import { protocol } from 'electron';
import { readPackAsset } from '@apackdev/host/packs/assets';
import { getAppEnvironment } from '../app-environment.ts';

/** What a file of a pack is served as, by its extension. Anything else is bytes. */
const MIME_TYPES: Record<string, string> = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  // A page compiles a WebAssembly module as it arrives (`instantiateStreaming`) only when it is served as one
  '.wasm': 'application/wasm',
};

/** Serves the pages what an installed pack's frontend is made of. Only once the app is ready, which Electron requires. */
export function servePacks(): void {
  protocol.handle('pack', (request) => {
    const asked = packRequestTarget(request.url);
    if (!asked) return new Response('Forbidden', { status: 403 });
    const { packId, buildRevision, filePath } = asked;
    try {
      const bytes = readPackAsset(join(getAppEnvironment().packsDir, packId), packId, buildRevision, filePath);
      const headers = new Headers({ 'Content-Type': MIME_TYPES[extname(filePath)] ?? 'application/octet-stream' });
      // Granted to whichever origin asked: only the app's own pages reach this handler (`file:`, which a request names
      // "null", or the dev server's). The in-app browser has a session of its own, which it isn't registered with.
      const origin = request.headers.get('Origin');
      if (origin) headers.set('Access-Control-Allow-Origin', origin);
      return new Response(new Uint8Array(bytes), { headers });
    } catch (error) {
      return new Response(error instanceof Error ? error.message : String(error), { status: 409 });
    }
  });
}

/**
 * The file a `pack://<pack id>/builds/<revision>/<file>` address names, or null for an address of any other shape. The
 * revision is part of the path so that what a module asks for relative to itself is of its own build too.
 */
export function packRequestTarget(requestUrl: string): { packId: string; buildRevision: string; filePath: string } | null {
  try {
    const url = new URL(requestUrl);
    if (url.protocol !== 'pack:' || !/^[a-z][a-z0-9-]*$/.test(url.hostname) || url.username || url.password || url.port) return null;
    const match = /^\/builds\/([a-f0-9]{64})\/(.+)$/.exec(decodeURIComponent(url.pathname));
    return match ? { packId: url.hostname, buildRevision: match[1]!, filePath: match[2]! } : null;
  } catch {
    return null;
  }
}
