import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { population } from '@apackdev/sdk/testing';
import { bundlePackFE, type BundleFEOptions } from '../../src/build/fe-bundler';
import { bundleExternals } from '../_support/pack-builds';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';

// A pack resolves the packages' built dist
await packagesBuiltOrRefuse();

const tmpDirs: string[] = [];

function makePack(entrySource: string, build: BundleFEOptions['build'] = {}) {
  // Its own `node_modules/@apackdev/*` link tree, so the fixture writes the pack and this links the packages. A pack
  // names the SDK and not EARS, which it reaches as its SDK's dependency
  const packDir = packFixture();
  tmpDirs.push(packDir);
  fs.mkdirSync(path.join(packDir, 'node_modules', '@apackdev'), { recursive: true });
  for (const name of ['sdk', 'ui']) {
    fs.symlinkSync(path.join(REPO_ROOT, 'packages', `apack-${name}`), path.join(packDir, 'node_modules', '@apackdev', name), 'dir');
  }
  const entry = path.join(packDir, 'src', 'entry.ts');
  fs.writeFileSync(entry, entrySource);
  return { packDir, bundle: () => bundlePackFE({ packDir, outputDir: path.join(packDir, 'dist'), entryPoint: entry, build }) };
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The files of a built frontend by their ending: what loads something on demand is in more than its entry */
const outputs = (packDir: string, ending: string) =>
  fs
    .readdirSync(path.join(packDir, 'dist'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith(ending))
    .map((file) => path.join(packDir, 'dist', file));
const outputText = (packDir: string) =>
  outputs(packDir, '.js')
    .map((file) => fs.readFileSync(file, 'utf-8'))
    .join('\n');
const outputExternals = async (packDir: string) => (await Promise.all(outputs(packDir, '.js').map(bundleExternals))).flat();

describe('bundlePackFE host binding guard', () => {
  it('fails when pack FE code inlines an SDK module that needs the host binding', async () => {
    const { bundle } = makePack(
      // onLog needs the bound app (createLogger alone doesn't: unbound, it writes to the console)
      `import { onLog } from '@apackdev/sdk/logger';\nexport const subscribe = onLog;\n`,
    );

    const failure = await bundle().then(
      () => '',
      (error: Error) => error.message,
    );
    expect(failure).toContain('No host is bound');
    expect(failure).toContain('Import chain: src/entry.ts → @apackdev/sdk/logger');
  });

  it("uses the host's @apackdev/ui instead of bundling it", async () => {
    const { packDir, bundle } = makePack(
      [
        "import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';",
        "import { useDebounce } from '@apackdev/ui/composables/useDebounce';",
        'export const ui = { TiptapEditor, useDebounce };',
      ].join('\n'),
    );

    await bundle();

    // Left for the host to resolve, which is what gives the pack the app's instance
    expect(await outputExternals(packDir)).toEqual(
      expect.arrayContaining(['@apackdev/ui/components/tiptap/TiptapEditor', '@apackdev/ui/composables/useDebounce']),
    );
    // No UI code: the editor's extensions, its styles or the debounce implementation
    expect(outputText(packDir)).not.toMatch(/createExtensions|ProseMirror|clearTimeout/);
  });

  it('bundles @apackdev/ui with build.bundleUi and still leaves the shared SDK modules it imports to the host', async () => {
    const { packDir, bundle } = makePack("import { groupTab } from '@apackdev/ui/tabs';\nexport const group = groupTab;\n", {
      bundleUi: true,
    });

    await bundle();

    expect(await outputExternals(packDir)).toContain('@apackdev/sdk/fe');
    expect(outputText(packDir)).toContain('groupTab');
  });

  it("uses the host's ProseMirror and tiptap menus when a pack bundles @apackdev/ui", async () => {
    const { packDir, bundle } = makePack(
      "import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';\nexport default TiptapEditor;\n",
      { bundleUi: true },
    );

    await bundle();

    expect(await outputExternals(packDir)).toEqual(expect.arrayContaining(['@tiptap/pm/state', '@tiptap/vue-3/menus']));
    // prosemirror-model's own code (its content-expression error) isn't inlined
    expect(outputText(packDir)).not.toContain('Invalid content for node');
  });

  it.each([
    { bundleUi: true, packConfig: false, generated: true },
    { bundleUi: true, packConfig: true, generated: true },
    { bundleUi: false, packConfig: false, generated: false },
  ])(
    'generates the Tailwind classes @apackdev/ui components use (bundleUi: $bundleUi, own tailwind config: $packConfig)',
    async ({ bundleUi, packConfig, generated }) => {
      const { packDir, bundle } = makePack(
        "import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';\nexport default TiptapEditor;\n",
        { bundleUi },
      );
      if (packConfig) {
        fs.writeFileSync(path.join(packDir, 'tailwind.config.js'), `export default { content: ['${packDir}/src/**/*.ts'] };\n`);
      }

      await bundle();

      const css = outputs(packDir, '.css')
        .map((file) => fs.readFileSync(file, 'utf-8'))
        .join('\n');
      // The pack's own module names no class, so the most common of all is there only when the kit's templates are read
      expect(/\.flex\s*\{/.test(css)).toBe(generated);
    },
  );

  // An author writes an icon's name in a feature, and codegen the import. The set is among the pack's packages where npm put it
  // beside them, and not where they are links or pnpm's
  it('bundles an icon for a pack that has no icon set, and the one of its own set for a pack that has', async () => {
    const icon = "import { NotebookPen } from 'lucide-vue-next';\nexport default { icons: { NotebookPen } };\n";
    const without = makePack(icon);
    await without.bundle();
    expect(await outputExternals(without.packDir)).toEqual(['vue']);
    expect(outputText(without.packDir)).toContain('notebook-pen');

    const having = makePack(icon);
    const set = path.join(having.packDir, 'node_modules', 'lucide-vue-next');
    fs.mkdirSync(set);
    fs.writeFileSync(path.join(set, 'package.json'), JSON.stringify({ name: 'lucide-vue-next', type: 'module', exports: './icons.js' }));
    fs.writeFileSync(path.join(set, 'icons.js'), "export const NotebookPen = 'drawn by the pack';\n");
    await having.bundle();
    expect(outputText(having.packDir)).toContain('drawn by the pack');
    expect(outputText(having.packDir)).not.toContain('notebook-pen');
  });

  it('compiles no @apackdev/ui SFC when a pack bundles @apackdev/ui', async () => {
    const { packDir, bundle } = makePack(
      "import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';\nexport default TiptapEditor;\n",
      { bundleUi: true },
    );

    await bundle();

    const sources = outputs(packDir, '.js.map').flatMap(
      (map) => (JSON.parse(fs.readFileSync(map, 'utf-8')) as { sources: string[] }).sources,
    );
    const uiSources = sources.filter((source) => source.includes('@apackdev/ui/') || source.includes('apack-ui/'));
    population('@apackdev/ui sources in the pack bundle', uiSources);
    // @apackdev/ui's build compiles its components, and a pack reads those
    expect(uiSources.filter((source) => /\.vue(\?|$)/.test(source))).toEqual([]);
  });

  it('drops the generated EARS facade from FE code that only uses the EARS constants', async () => {
    const { packDir, bundle } = makePack(`import { EARS } from './ears';\nexport const kind = EARS.Entity.Memo;\n`);
    // Shape of #generated/ears: the EARS namespace plus the pure typed-helpers factory call
    fs.writeFileSync(
      path.join(packDir, 'src', 'ears.ts'),
      [
        "export namespace EARS { export namespace Entity { export const Memo = 'Memo'; } }",
        "import { defineEars, type UntypedSchema } from '@apackdev/sdk/ears';",
        'export const { query, newId } = /*#__PURE__*/ defineEars<UntypedSchema & { shapes: { Memo: { text: string } } }>();',
      ].join('\n'),
    );

    await bundle();

    expect(outputText(packDir)).not.toContain('defineEars');
    expect(outputText(packDir)).toContain('Memo');
  });

  it('builds when SDK imports are left to the host', async () => {
    const { packDir, bundle } = makePack(
      `import { bindFeHost } from '@apackdev/sdk/runtime';\nimport { compareVersions } from '@apackdev/sdk/utils/pure';\n`
        // What #generated/events imports: a pack's frontend sends through the host's transport
        + `import { packSends } from '@apackdev/sdk/events';\n`
        + `export const x = [bindFeHost, compareVersions, packSends('fixture-pack')];\n`,
    );

    await bundle();

    expect(await outputExternals(packDir)).toEqual(expect.arrayContaining(['@apackdev/sdk/runtime', '@apackdev/sdk/events']));
  });
});
