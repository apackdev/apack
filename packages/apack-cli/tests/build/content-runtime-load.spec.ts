import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { bundlePackContentRuntime } from '../../src/build/be-bundler';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { formatNodeOptions, parseNodeOptions } from '@apackdev/host/build/source-resolution';

/** A content runtime that bundles but can't load where dependents' unit tests load it fails `apack pack build` */
const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function pack(repository: string): string {
  const dir = packFixture({ manifest: { id: 'load-pack', name: 'Load' }, nodeModules: path.join(REPO_ROOT, 'node_modules') });
  tmpDirs.push(dir);
  const files: Record<string, string> = {
    'src/repository.ts': repository,
    'src/__generated__/content-runtime.ts': [
      "import type { ContentRuntime } from '@apackdev/sdk/framework';",
      "import { memoQueries } from '../repository';",
      "export const contentRuntime: ContentRuntime = { id: 'load-pack', declarationRevision: 'fixture', entities: { Memo: 'Memo' }, relKinds: {}, roles: {}, repositories: { memoQueries }, contentWriters: {} };",
    ].join('\n'),
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

describe('apack pack build loads the content runtime it bundles', () => {
  it('passes a content runtime that uses only @apackdev/sdk', async () => {
    const dir = pack("import { findRelations } from '@apackdev/sdk/ears';\nexport const memoQueries = { links: findRelations };\n");
    expect(await bundlePackContentRuntime(dir, path.join(dir, 'dist'))).toEqual({ success: true });
  });

  it('passes when the caller carries the source condition, as npm test and PACK_DIR builds do', async () => {
    // The check loads the bundle in a child process. Inheriting --conditions=@apackdev/source would make
    // that child resolve the packages' TypeScript with no loader to read it, and the build would fail
    // naming the pack's content runtime rather than the loader.
    const dir = pack("import { findRelations } from '@apackdev/sdk/ears';\nexport const memoQueries = { links: findRelations };\n");
    const before = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = `${before ?? ''} --conditions=@apackdev/source`.trim();
    try {
      expect(await bundlePackContentRuntime(dir, path.join(dir, 'dist'))).toEqual({ success: true });
    } finally {
      if (before === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = before;
    }
  });

  it('fails one bundling a native addon', async () => {
    // The shape of node-gyp-build and bindings: the addon path is computed, so esbuild leaves the require
    const dir = pack(
      [
        "import { createRequire } from 'node:module';",
        "const addon = 'memo_index';",
        'const native = createRequire(import.meta.url)(`./build/Release/${addon}.node`);',
        'export const memoQueries = { search: native.search };',
      ].join('\n'),
    );
    const result = await bundlePackContentRuntime(dir, path.join(dir, 'dist'));
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Cannot find module '.*memo_index\.node'/);
  });

  it('refuses a runtime that needs compiler initialization instead of replaying compiler hooks', async () => {
    const dir = pack("if (!globalThis.apackHost) throw new Error('requires compiler initialization');\nexport const memoQueries = {};\n");
    const marker = path.join(dir, 'replayed');
    const preload = path.join(dir, 'compiler-init.cjs');
    fs.writeFileSync(preload, `globalThis.apackHost = {}; require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'require');`);
    const imported = path.join(dir, 'compiler-init.mjs');
    fs.writeFileSync(
      imported,
      `import fs from 'node:fs'; globalThis.apackHost = {}; fs.writeFileSync(${JSON.stringify(marker)}, 'import');`,
    );
    const before = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = formatNodeOptions([
      ...parseNodeOptions(before),
      '--require',
      preload,
      '--import',
      pathToFileURL(imported).href,
    ]);
    try {
      const result = await bundlePackContentRuntime(dir, path.join(dir, 'dist'));
      expect(result.success).toBe(false);
      expect(result.error).toContain('requires compiler initialization');
      expect(fs.existsSync(marker)).toBe(false);
    } finally {
      if (before === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = before;
    }
  });

  it('fails one that throws while loading', async () => {
    const dir = pack(
      "if (!('apackHost' in globalThis)) throw new Error('memo repository needs the app');\nexport const memoQueries = {};\n",
    );
    const result = await bundlePackContentRuntime(dir, path.join(dir, 'dist'));
    expect(result.error).toContain('memo repository needs the app');
  });
});
