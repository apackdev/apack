import { test, expect } from '@apackdev/tools/testing';

/**
 * A pack's WebAssembly module loads from its installed build, over `pack://`, inside the app.
 *
 * A pack may ship one beside its frontend, and it is worth nothing unless a window can fetch and instantiate it from
 * the revision that the app installed. No unit test can answer that: the protocol handler, the installed layout and the
 * browser's WebAssembly are all real here, and none of them is in a vitest process.
 *
 * `public/answer.wasm` is 39 bytes, hand-assembled: a module exporting one function returning 42. The subject is the
 * route and not what a module can do, so a larger one would show nothing more.
 *
 * **The base comes from the document rather than from a guess.** A pack's stylesheet is loaded from
 * `pack://<id>/builds/<revision>/runtime/fe.css`, so the revision the app accepted is already in the DOM;
 * constructing it from a build read off disk would test a URL this app might not be serving.
 */
test('a pack ships a WebAssembly module and the window instantiates it', async ({ appPage }) => {
  const page = appPage;

  const base = await page.evaluate(() => {
    const link = document.querySelector<HTMLLinkElement>('link[href^="pack://e2e-fixture/builds/"]');
    return link?.href.replace(/[^/]+$/, '') ?? null;
  });
  expect(base, "the fixture pack's stylesheet names its accepted build revision").toContain('pack://e2e-fixture/builds/');

  const loaded = await page.evaluate(async (from: string) => {
    const response = await fetch(`${from}answer.wasm`);
    const type = response.headers.get('content-type');
    // `instantiateStreaming` is the path the type matters for, and the one a core would use
    const { instance } = await WebAssembly.instantiateStreaming(response.clone());
    const buffered = await WebAssembly.instantiate(await response.arrayBuffer());
    return {
      type,
      streaming: (instance.exports.answer as () => number)(),
      buffered: (buffered.instance.exports.answer as () => number)(),
    };
  }, base!);

  // The MIME type is not cosmetic: `instantiateStreaming` refuses any other, and the whole reason
  // `application/wasm` is in the protocol's table is this call
  expect(loaded.type, 'served as application/wasm').toBe('application/wasm');
  expect(loaded.streaming, 'the module instantiated from the stream and ran').toBe(42);
  expect(loaded.buffered, 'and from a buffer, which is the fallback if streaming is ever refused').toBe(42);
});
