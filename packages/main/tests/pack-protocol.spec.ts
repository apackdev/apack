// What a page gets for the address of a pack's file: the bytes of the build it accepted, or a refusal. The addresses are
// a page's to write, so each case asks for one as a page would.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { packBuildRevision, sealPackBuild } from '@apackdev/host/packs';
import { protocol, resetElectronStub } from './electron-stub.ts';

const environment = vi.hoisted(() => ({ packsDir: '' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

const { packRequestTarget, servePacks } = await import('../src/modules/pack-protocol.ts');

const revision = 'a'.repeat(64);
const base = `pack://my-pack/builds/${revision}/runtime/fe.js`;

it('retains the build identity in relative module, stylesheet and font requests', () => {
  for (const relative of ['chunks/widget.js', 'fe.css', '../fonts/ui.woff2']) {
    expect(packRequestTarget(new URL(relative, base).href)?.buildRevision).toBe(revision);
  }
  expect(packRequestTarget(base)).toEqual({ packId: 'my-pack', buildRevision: revision, filePath: 'runtime/fe.js' });
  expect(packRequestTarget(base.replace('fe.js', 'a%20b.js'))?.filePath).toBe('runtime/a b.js');
});

it('refuses unversioned URLs, malformed revisions, foreign schemes and invalid owners', () => {
  for (const url of [
    'pack://my-pack/runtime/fe.js',
    'pack://my-pack/builds/short/runtime/fe.js',
    base.replace('pack:', 'https:'),
    base.replace('my-pack', '..'),
    base.replace('my-pack', 'pack_x'),
    base.replace('my-pack', '1pack'),
    base.replace('fe.js', '%zz'),
    'not a url',
  ])
    expect(packRequestTarget(url), url).toBeNull();
});

describe('the files of an installed pack', () => {
  let tmp: string;
  let dir: string;
  let accepted: string;
  function write(file: string, body: string | Buffer) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), body);
  }
  const seal = () => packBuildRevision(sealPackBuild(dir, { id: 'my-pack', name: 'My pack', version: '1.0.0', features: {} }));
  const fetchPack = async (address: string, headers = {}) => protocol.schemes.get('pack')!(new Request(address, { headers }));
  /** `file` as it was in the build `of`, encoded whole, since the segments of an address are resolved before it is sent */
  const read = (file = 'runtime/fe.js', of = accepted) => fetchPack(`pack://my-pack/builds/${of}/${encodeURIComponent(file)}`);
  /** Why it is refused */
  const refusal = async (response: Promise<Response>) => {
    const refused = await response;
    expect(refused.status).toBe(409);
    return refused.text();
  };

  beforeEach(() => {
    resetElectronStub();
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pack-assets-')));
    environment.packsDir = path.join(tmp, 'packs');
    dir = path.join(environment.packsDir, 'my-pack');
    write('runtime/fe.js', 'export default {};');
    write('runtime/chunks/widget.js', 'export const widget = 1;');
    write('runtime/fe.css', 'body { color: red; }');
    write('runtime/worker.mjs', 'export {};');
    write('runtime/mark.svg', '<svg xmlns="http://www.w3.org/2000/svg" />');
    accepted = seal();
    servePacks();
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // A page refuses a module, a stylesheet or an SVG picture that is served as anything else
  it('are the verified bytes, relative chunks and styles included, each as what it is', async () => {
    for (const [file, body, type] of [
      ['runtime/fe.js', 'export default {};', 'application/javascript'],
      ['runtime/chunks/widget.js', 'export const widget = 1;', 'application/javascript'],
      ['runtime/worker.mjs', 'export {};', 'application/javascript'],
      ['runtime/fe.css', 'body { color: red; }', 'text/css'],
      ['runtime/mark.svg', '<svg xmlns="http://www.w3.org/2000/svg" />', 'image/svg+xml'],
    ] as const) {
      const response = await read(file);
      expect(await response.text()).toBe(body);
      expect(response.headers.get('Content-Type')).toBe(type);
    }
  });

  it('may be read by the page that asks, whose origin a request names', async () => {
    const at = `pack://my-pack/builds/${accepted}/runtime/fe.js`;
    expect((await fetchPack(at, { Origin: 'null' })).headers.get('Access-Control-Allow-Origin')).toBe('null');
    expect((await fetchPack(at)).headers.has('Access-Control-Allow-Origin')).toBe(false);
  });

  it('are none for an address of another shape', async () => {
    expect((await fetchPack('pack://my-pack/runtime/fe.js')).status).toBe(403);
  });

  /**
   * **A WebAssembly module travels the same route as a module or a stylesheet, bytes intact.**
   *
   * A pack ships one as a public asset, so it is a file in the layout rather than something the bundler
   * inlines: a Vite library build has no asset base and turns an imported `.wasm` into a base64 data URL,
   * measured at 1,125,737 characters for an 828 KB module against a 10 KB bundle without it. A file is
   * recorded in the receipt and served over `pack://`; an inlined one is never a request at all.
   *
   * Binary, so the case would catch a route that decoded or re-encoded on the way through — a zero byte
   * and a byte above the ASCII range are the two that a text path mangles. And served as what it is, since
   * `instantiateStreaming` refuses anything else.
   */
  it('are byte for byte what was built, which is what a WebAssembly module needs', async () => {
    const module = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0xff, 0x00, 0x80]);
    write('runtime/ghostty-vt.wasm', module);
    const response = await read('runtime/ghostty-vt.wasm', seal());
    expect(Buffer.from(await response.arrayBuffer()).equals(module)).toBe(true);
    expect(response.headers.get('Content-Type')).toBe('application/wasm');
  });

  it('are refused once one has changed, without manufacturing a new build identity', async () => {
    write('runtime/chunks/widget.js', 'export const widget = 2;');
    expect(await refusal(read('runtime/chunks/widget.js'))).toContain('changed; rebuild and reinstall');
  });

  it('are refused to an old module base after replacement, even when the entry bytes are identical', async () => {
    write('runtime/chunks/widget.js', 'export const widget = 2;');
    const replacement = seal();
    expect(replacement).not.toBe(accepted);
    expect(await refusal(read())).toContain('build changed');
    expect(await (await read('runtime/chunks/widget.js', replacement)).text()).toContain('= 2');
  });

  it('are refused when unlisted or missing, and so is a missing pack, without a shipped fallback', async () => {
    write('runtime/unlisted.js', 'unexpected');
    expect(await refusal(read('runtime/unlisted.js'))).toContain('does not declare asset');
    fs.rmSync(path.join(dir, 'runtime/fe.js'));
    await refusal(read());
    fs.rmSync(dir, { recursive: true });
    fs.mkdirSync(path.join(tmp, 'app', 'my-pack', 'dist', 'runtime'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'app', 'my-pack', 'dist', 'runtime', 'fe.js'), 'shipped');
    await refusal(read());
  });

  it.each(['../outside.js', '/runtime/fe.js', 'runtime/../fe.js', 'runtime\\fe.js'])(
    'are none at the noncanonical path %s',
    async (file) => {
      expect(await refusal(read(file))).toBe('Invalid pack asset request');
    },
  );

  it('are refused when a symlink stands in for an accepted file or directory', async () => {
    const file = path.join(dir, 'runtime/fe.js');
    const outside = path.join(tmp, 'outside.js');
    fs.copyFileSync(file, outside);
    fs.rmSync(file);
    fs.symlinkSync(outside, file);
    await refusal(read());
    fs.rmSync(file);
    fs.writeFileSync(file, 'export default {};');
    const chunks = path.join(dir, 'runtime/chunks');
    const moved = path.join(tmp, 'chunks');
    fs.renameSync(chunks, moved);
    fs.symlinkSync(moved, chunks);
    expect(await refusal(read('runtime/chunks/widget.js'))).toContain('symbolic link');
  });
});
