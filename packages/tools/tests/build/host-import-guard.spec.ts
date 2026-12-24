import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { bundlePackRuntime } from '../../src/build/be-bundler';
import { bundlePackFE } from '../../src/build/fe-bundler';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';

/** Pack code that imports the app's private @apackdev/host fails `apack pack build`, not the app at load */
const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function pack(files: Record<string, string>): string {
  const dir = packFixture({ files, nodeModules: path.join(REPO_ROOT, 'node_modules') });
  tmpDirs.push(dir);
  return dir;
}

const bundleBackend = (dir: string) => bundlePackRuntime(dir, path.join(dir, 'dist'));
const bundleFrontend = (dir: string) =>
  bundlePackFE({ packDir: dir, outputDir: path.join(dir, 'dist'), entryPoint: path.join(dir, 'src', 'entry.ts'), build: {} });

const HOST_IMPORT = "import { edgeStore } from '@apackdev/host/ears';\nexport const registration = { edgeStore };\n";
const HOST_ERROR = /@apackdev\/host\/ears is the app's private host package; packs import @apackdev\/sdk instead/;

describe('apack pack build rejects @apackdev/host imports', () => {
  it('in the backend runtime', async () => {
    const dir = pack({ 'pack.ts': HOST_IMPORT });
    await expect(bundleBackend(dir)).rejects.toThrow(HOST_ERROR);
  });

  it('in the frontend bundle', async () => {
    const dir = pack({ 'src/entry.ts': "import { registerPackFE } from '@apackdev/host/fe';\nexport default registerPackFE;\n" });
    await expect(bundleFrontend(dir)).rejects.toThrow(/@apackdev\/host\/fe is the app's private host package/);
  });

  it('rejects an export only the app loads, the elmdb databases', async () => {
    const dir = pack({
      'pack.ts': "import { openDatabase } from '@elmdb/ears/database';\nexport const registration = { openDatabase };\n",
    });
    await expect(bundleBackend(dir)).rejects.toThrow(/@elmdb\/ears\/database is only for the app[\s\S]*packs can't import it/);
  });

  it('rejects private @apackdev/pack-format and @apackdev/pack-build imports in backend and frontend bundles', async () => {
    const beFormatDir = pack({
      'pack.ts': "import { parseManifest } from '@apackdev/pack-format';\nexport const registration = { parseManifest };\n",
    });
    await expect(bundleBackend(beFormatDir)).rejects.toThrow(/@apackdev\/pack-format is a private apack tooling package/);

    const beBuildDir = pack({
      'pack.ts': "import { compileContent } from '@apackdev/pack-build';\nexport const registration = { compileContent };\n",
    });
    await expect(bundleBackend(beBuildDir)).rejects.toThrow(/@apackdev\/pack-build is a private apack tooling package/);

    const feFormatDir = pack({ 'src/entry.ts': "import { parseManifest } from '@apackdev/pack-format';\nexport default parseManifest;\n" });
    await expect(bundleFrontend(feFormatDir)).rejects.toThrow(/@apackdev\/pack-format is a private apack tooling package/);
  });

  it('still bundles pack code that imports @apackdev/sdk', async () => {
    const dir = pack({
      'pack.ts': "import { findRelations } from '@apackdev/sdk/ears';\nexport const registration = { findRelations };\n",
    });
    expect(await bundleBackend(dir)).toContain(path.join(dir, 'pack.ts'));
  });
});

// Each would build and then fail as the app loads the pack, which finds none of them outside a window
describe('apack pack build rejects what only a window has in backend code', () => {
  it('fails the backend runtime that imports one, naming it', async () => {
    const dir = pack({ 'pack.ts': "import { ref } from 'vue';\nexport const registration = { ref };\n" });
    await expect(bundleBackend(dir)).rejects.toThrow(/vue is only for a pack's frontend; backend code can't import it/);
  });

  it('fails a subpath of one too', async () => {
    const dir = pack({
      'pack.ts': "import * as dates from 'reka-ui/date';\nexport const registration = { dates };\n",
    });
    await expect(bundleBackend(dir)).rejects.toThrow(/reka-ui\/date is only for a pack's frontend/);
  });

  it.each(['@apackdev/sdk/fe', '@apackdev/sdk/fe/references', '#generated/fe.ts'])(
    'fails what of the SDK and of the pack is for a window, in the file that imports it: %s',
    async (specifier) => {
      const dir = pack({
        'pack.ts': "export { registration } from './src/system.ts';\n",
        'src/system.ts': `import * as registration from '${specifier}';\nexport { registration };\n`,
        'src/__generated__/fe.ts': "import { packWindow } from '@apackdev/sdk/fe';\nexport const { useFeature } = packWindow('mine');\n",
      });
      await expect(bundleBackend(dir)).rejects.toThrow(
        new RegExp(`${specifier} is only for a pack's frontend; backend code can't import it \\(imported from .*src/system\\.ts\\)`),
      );
    },
  );

  it('fails a component imported where a definition names its path', async () => {
    const dir = pack({
      'src/page.vue': '<template><div /></template>\n',
      'pack.ts': "import page from './src/page.vue';\nexport const registration = { page };\n",
    });
    await expect(bundleBackend(dir)).rejects.toThrow(
      "./src/page.vue is only for a pack's frontend; backend code can't import it, and a definition names it by its path",
    );
  });
});
