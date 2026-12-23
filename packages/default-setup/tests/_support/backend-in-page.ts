// The pack's runtime in a spec that also draws: the backend a window talks to, in the window's own process. A spec
// imports it before anything else.

// jsdom has its own kind of bytes, and esbuild refuses to be loaded where what encodes a text answers another kind
globalThis.Uint8Array = Object.getPrototypeOf(Buffer) as Uint8ArrayConstructor;
globalThis.ArrayBuffer = Buffer.alloc(0).buffer.constructor as ArrayBufferConstructor;
await import('../setup.ts');
export {};
