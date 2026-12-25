// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { builtPagePolicy, servedPagePolicy } from '../content-security-policy.ts';

const IMPORT_MAP = '{ "imports": { "vue": "./assets/vue.js" } }';

/** A policy as a browser reads it: what each directive allows */
const parse = (policy: string) =>
  new Map(
    policy.split(';').map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/);
      return [name, sources];
    }),
  );
const packaged = parse(builtPagePolicy(IMPORT_MAP));
/** What loads code: a worker is a script of its own */
const CODE = ['script-src', 'worker-src'];

describe("the packaged app's policy", () => {
  it('refuses what it does not name', () => {
    expect(packaged.get('default-src')).toEqual(["'none'"]);
    // The ones that `default-src` does not stand in for
    for (const directive of ['base-uri', 'form-action']) expect(packaged.get(directive)).toEqual(["'none'"]);
    expect(packaged.has('frame-src')).toBe(false);
    expect(packaged.get('object-src')).toEqual(["'none'"]);
  });

  it('runs no script that is text in the page, or made of text', () => {
    for (const directive of CODE) {
      for (const source of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", 'data:', 'blob:'])
        expect(packaged.get(directive), directive).not.toContain(source);
    }
  });

  it('takes script from the app and its packs alone, never from an address', () => {
    for (const directive of CODE) {
      for (const source of packaged.get(directive)!) expect(source, directive).toMatch(/^('self'|pack:|'wasm-unsafe-eval'|'sha256-.+')$/);
    }
  });

  it('lets a picture be read from wherever one may be drawn, which copying, saving and attaching it takes', () => {
    const drawn = packaged.get('img-src')!.filter((source) => source !== "'self'");
    expect(drawn).toContain('http:');
    for (const source of drawn) expect(packaged.get('connect-src')).toContain(source);
  });

  it('names no dev server: on a user’s machine anything may be listening', () => {
    expect(builtPagePolicy(IMPORT_MAP)).not.toMatch(/127\.0\.0\.1|localhost|ws:|\*/);
  });

  it('allows the import map it was given and no other', () => {
    const hashes = (importMap: string) =>
      parse(builtPagePolicy(importMap))
        .get('script-src')!
        .filter((source) => source.startsWith("'sha256-"));
    expect(hashes(IMPORT_MAP)).toHaveLength(1);
    expect(hashes(IMPORT_MAP)).not.toEqual(hashes(IMPORT_MAP.replace('vue.js', 'other.js')));
  });

  it('is written in a <meta>, where frame-ancestors is ignored with a warning', () => {
    expect(packaged.has('frame-ancestors')).toBe(false);
    expect(builtPagePolicy(IMPORT_MAP)).not.toContain('"');
  });
});

describe('the policies of development', () => {
  const development = parse(builtPagePolicy(IMPORT_MAP, { development: true }));
  const served = parse(servedPagePolicy(IMPORT_MAP));

  it('still run no script that is text, so what a page does there it does when packaged', () => {
    for (const policy of [development, served]) {
      for (const source of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'"]) expect(policy.get('script-src')).not.toContain(source);
    }
  });

  it('let in servers on this machine and nothing further', () => {
    for (const policy of [development, served]) {
      const added = [...policy].flatMap(([name, sources]) => sources.filter((source) => !packaged.get(name)?.includes(source)));
      const servers = added.filter((source) => /^\w+:\/\//.test(source));
      expect(servers).not.toEqual([]);
      for (const server of servers) expect(server).toMatch(/^(http|ws):\/\/127\.0\.0\.1:\*$/);
    }
  });

  it('keep the served page, which has an address, out of every frame', () => {
    expect(served.get('frame-ancestors')).toEqual(["'none'"]);
  });
});
