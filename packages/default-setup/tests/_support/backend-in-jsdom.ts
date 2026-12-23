// Lets the backend run beside a page in jsdom, whose `Uint8Array` is of its own realm: esbuild, which the harness loads,
// refuses to run where Node's TextEncoder answers another. Import it before the harness.
import { TextDecoder, TextEncoder } from 'node:util';

const { constructor: Uint8Array } = Object.getPrototypeOf(new TextEncoder().encode('')) as object;
Object.assign(globalThis, { TextDecoder, TextEncoder, Uint8Array });
