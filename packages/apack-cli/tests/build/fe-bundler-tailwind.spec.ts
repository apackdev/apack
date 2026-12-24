import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { uiTailwindPreset } from '@apackdev/ui/tailwind-preset';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PackManifest } from '@apackdev/pack-format';
import { bundlePackFE, type BundleFEOptions } from '../../src/build/fe-bundler';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

/**
 * A pack whose Tailwind setup doesn't work must never build quietly: the bundle would load with
 * every component unstyled and nothing to read anywhere. See `tailwindPostcssPlugins`.
 */

const tmpDirs: string[] = [];
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

interface PackFiles {
  build?: PackManifest['build'];
  tailwindConfig?: string;
  /** What the config imports */
  theme?: string;
  entry?: string;
  /** Link the repo's node_modules, so @apackdev/ui and vue resolve (default: yes) */
  linkNodeModules?: boolean;
}

function makePack({ build, tailwindConfig, theme, entry, linkNodeModules = true }: PackFiles): string {
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-tw-'));
  tmpDirs.push(packDir);
  fs.writeFileSync(path.join(packDir, 'package.json'), JSON.stringify({ name: 'tw-pack', type: 'module' }));
  fs.writeFileSync(path.join(packDir, 'apack.json'), JSON.stringify({ id: 'tw-pack', name: 'TW Pack', version: '1.0.0', build }));
  if (linkNodeModules) fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(packDir, 'node_modules'), 'dir');
  if (tailwindConfig !== undefined) fs.writeFileSync(path.join(packDir, 'tailwind.config.ts'), tailwindConfig);
  if (theme !== undefined) fs.writeFileSync(path.join(packDir, 'theme.ts'), theme);
  fs.mkdirSync(path.join(packDir, 'src'));
  fs.writeFileSync(path.join(packDir, 'src', 'entry.ts'), entry ?? "export const cls = 'text-[#abc123]';\n");
  return packDir;
}

const bundleOptions = (packDir: string): BundleFEOptions => ({
  packDir,
  outputDir: path.join(packDir, 'dist'),
  entryPoint: path.join(packDir, 'src', 'entry.ts'),
  build: JSON.parse(fs.readFileSync(path.join(packDir, 'apack.json'), 'utf-8')).build,
});

const build = (packDir: string) => bundlePackFE(bundleOptions(packDir));

/** What a build that must fail says */
const failed = (building: Promise<unknown>): Promise<string> =>
  building.then(
    () => 'it built',
    (error: Error) => error.message,
  );

function emittedCss(packDir: string): string {
  const dist = path.join(packDir, 'dist');
  return fs
    .readdirSync(dist)
    .filter((f) => f.endsWith('.css'))
    .map((f) => fs.readFileSync(path.join(dist, f), 'utf-8'))
    .join('\n');
}

describe('pack FE Tailwind setup', () => {
  it('generates the classes a pack uses', async () => {
    const packDir = makePack({});
    await build(packDir);
    expect(emittedCss(packDir)).toContain('#abc123');
  });

  // A disk that ignores case answers to a folder's name however someone types it, and Vite names a module as the disk does
  it.runIf(fs.existsSync(import.meta.filename.toUpperCase()))('generates them wherever the folder was typed in another case', async () => {
    const packDir = makePack({});
    const typed = path.join(path.dirname(packDir), path.basename(packDir).toUpperCase());
    await build(typed);
    expect(emittedCss(packDir)).toContain('#abc123');
  });

  it("makes a class of every colour of the app's theme, and leaves what the colour is to the window", async () => {
    const names = Object.entries(uiTailwindPreset.theme.extend.colors).flatMap(([name, value]) =>
      typeof value === 'string' ? [name] : Object.keys(value).map((shade) => (shade === 'DEFAULT' ? name : `${name}-${shade}`)),
    );
    expect(names).toEqual(expect.arrayContaining(['raised', 'fg-muted', 'danger']));
    const packDir = makePack({ entry: `export const cls = '${names.map((name) => `bg-${name}`).join(' ')}';\n` });
    await build(packDir);
    const css = emittedCss(packDir);
    expect(names.filter((name) => !new RegExp(`\\.bg-${name}\\s*\\{`).test(css))).toEqual([]);
    // A value here would come after the window's stylesheet and hold every window to one theme
    expect(css).not.toMatch(/--(?:raised|fg-muted|danger)\s*:/);
  });

  it("adds the app's theme to a pack's own config, whose names win", async () => {
    const packDir = makePack({
      tailwindConfig:
        "export default { content: ['./src/**/*.ts'], theme: { extend: { colors: { proof: '#123456', raised: '#abcdef' } } } };\n",
      entry: "export const cls = 'bg-proof bg-raised bg-surface';\n",
    });
    await build(packDir);
    const css = emittedCss(packDir);
    expect(css).toContain('18 52 86');
    expect(css).toContain('171 205 239');
    expect(css).toContain('var(--surface)');
  });

  it("takes a pack's own config as it says now, wherever it was started, and names the files it is written in", async () => {
    const packDir = makePack({
      tailwindConfig:
        "import { proof } from './theme.ts';\nexport default { content: ['./src/**/*.ts', '!./src/entry.spec.ts'], theme: { extend: { colors: { proof } } } };\n",
      theme: "export const proof = '#123456';\n",
      entry: "export const cls = 'bg-proof';\n",
    });
    fs.writeFileSync(path.join(packDir, 'src', 'entry.spec.ts'), "export const cls = 'text-proof';\n");
    const read = new Set((await build(packDir)).map((file) => path.basename(file)));
    expect([...read]).toEqual(expect.arrayContaining(['tailwind.config.ts', 'theme.ts']));
    expect(emittedCss(packDir)).toContain('.bg-proof');
    expect(emittedCss(packDir)).toContain('18 52 86');
    expect(emittedCss(packDir)).not.toContain('.text-proof');

    // The dev server asks again in the process that has read it
    fs.writeFileSync(path.join(packDir, 'theme.ts'), "export const proof = '#abcdef';\n");
    await build(packDir);
    expect(emittedCss(packDir)).toContain('171 205 239');
  });

  it("builds a pack that does not depend on @apackdev/ui with Tailwind's own theme", async () => {
    const packDir = makePack({ entry: "export const cls = 'bg-raised text-red-500';\n", linkNodeModules: false });
    await build(packDir);
    const css = emittedCss(packDir);
    expect(css).toContain('.text-red-500');
    expect(css).not.toContain('.bg-raised');
  });

  it('fails the build when a pack that bundles @apackdev/ui has a tailwind.config that throws', async () => {
    const packDir = makePack({
      build: { bundleUi: true },
      tailwindConfig: "throw new Error('bad tailwind config');\n",
    });
    const failure = await failed(build(packDir));
    expect(failure).toContain('tailwind.config.ts');
    expect(failure).toContain('bad tailwind config');
  });

  it("fails the build when a pack's tailwind.config has no usable content", async () => {
    const packDir = makePack({ tailwindConfig: 'export default { theme: {} };\n' });
    const failure = await failed(build(packDir));
    expect(failure).toContain('`content`');
  });

  it("fails the build when a bundleUi pack can't resolve @apackdev/ui", async () => {
    const packDir = makePack({ build: { bundleUi: true }, linkNodeModules: false });
    const failure = await failed(build(packDir));
    expect(failure).toContain('@apackdev/ui');
    expect(failure).toContain('build.bundleUi');
  });

  /** A bundleUi pack whose @apackdev/ui resolves to a copy with these built files; none is a checkout before packages:build */
  function packWithUi(dist: Record<string, string> = {}): string {
    const packDir = makePack({ build: { bundleUi: true }, linkNodeModules: false });
    const modules = path.join(packDir, 'node_modules', '@apackdev');
    fs.mkdirSync(path.join(modules, 'ui'), { recursive: true });
    for (const entry of fs.readdirSync(path.join(REPO_ROOT, 'node_modules'))) {
      if (entry === '@apackdev' || entry.startsWith('.')) continue;
      fs.symlinkSync(path.join(REPO_ROOT, 'node_modules', entry), path.join(packDir, 'node_modules', entry), 'dir');
    }
    fs.symlinkSync(path.join(REPO_ROOT, 'packages', 'apack-sdk'), path.join(modules, 'sdk'), 'dir');
    fs.writeFileSync(
      path.join(modules, 'ui', 'package.json'),
      JSON.stringify({
        name: '@apackdev/ui',
        version: '0.0.0',
        type: 'module',
        exports: { './package.json': './package.json', './*': './dist/*.js' },
      }),
    );
    for (const [file, content] of Object.entries(dist)) {
      fs.mkdirSync(path.dirname(path.join(modules, 'ui', 'dist', file)), { recursive: true });
      fs.writeFileSync(path.join(modules, 'ui', 'dist', file), content);
    }
    return packDir;
  }

  it('makes the classes of the @apackdev/ui a pack bundles', async () => {
    const packDir = packWithUi({
      'design/Button.js': "export default { class: 'bg-solid' };\n",
      'tailwind-preset.js': "export const uiTailwindPreset = { theme: { extend: { colors: { solid: 'rgb(var(--solid))' } } } };\n",
    });
    await build(packDir);
    expect(emittedCss(packDir)).toContain('.bg-solid');
  });

  it("fails the build when a bundleUi pack's @apackdev/ui has no build to read classes from", async () => {
    // Resolving the package isn't enough: Tailwind reads its compiled output, and an empty dist globs
    // nothing, which would ship every @apackdev/ui component unstyled with no error at all.
    const packDir = packWithUi();

    const failure = await failed(build(packDir));
    expect(failure).toContain('@apackdev/ui has no built modules');
    expect(failure).toContain('packages:ensure');
  });

  it("fails the build when a bundleUi pack's @apackdev/ui dist holds no module to read", async () => {
    // A dist with only declarations in it is the same silence: Tailwind's glob matches no file either
    // way, so "the directory exists and is not empty" is not the question worth asking
    const packDir = packWithUi({ 'design/Button.d.ts': 'export declare const x: number;\n' });

    const failure = await failed(build(packDir));
    expect(failure).toContain('@apackdev/ui has no built modules');
  });

  /**
   * An unparseable tsconfig fails the build, and nothing in this build reads that file to say so.
   *
   * The case has been rewritten twice for the same reason each time — it was pinning a *mechanism* rather
   * than a property. It began as a block comment, because the alias reader's line-comment stripping could
   * not parse one and the build carried on without the aliases; when that reader moved to TypeScript's own
   * (`c9033ebd7`) it became a tsconfig no reader can make sense of, warning and then failing; and now the
   * reader is gone entirely, packs naming their own modules with `#` subpath imports, so there is no warning
   * left to assert.
   *
   * What survived all three is the property worth having: **Vite parses the pack's tsconfig itself and
   * refuses it.** That does not depend on anything this repo wrote.
   */
  it('does not build a pack whose tsconfig cannot be parsed', async () => {
    const packDir = makePack({});
    fs.writeFileSync(path.join(packDir, 'tsconfig.json'), '{ "compilerOptions": { not json');

    const failure = await failed(build(packDir));
    expect(failure, 'vite parses the same file and refuses it').toContain('tsconfig.json');
  });
});

describe('pack FE Tailwind setup when Tailwind cannot be loaded', () => {
  async function buildWithoutTailwind(packDir: string) {
    vi.resetModules();
    vi.doMock('tailwindcss', () => {
      throw new Error('Cannot find module tailwindcss');
    });
    try {
      const { bundlePackFE: bundle } = await import('../../src/build/fe-bundler');
      return await bundle(bundleOptions(packDir));
    } finally {
      vi.doUnmock('tailwindcss');
      vi.resetModules();
    }
  }

  it('warns and builds on for a pack that gave no sign it needs Tailwind', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const packDir = makePack({});
    await buildWithoutTailwind(packDir);
    expect(warn.mock.calls.flat().join('\n')).toContain("Tailwind CSS couldn't be loaded");
  });

  it('fails the build for a pack that bundles @apackdev/ui', async () => {
    const packDir = makePack({ build: { bundleUi: true } });
    const failure = await failed(buildWithoutTailwind(packDir));
    expect(failure).toContain("Tailwind CSS couldn't be loaded");
    expect(failure).toContain('build.bundleUi');
  });

  it('fails the build for a pack that has its own tailwind.config', async () => {
    const packDir = makePack({ tailwindConfig: "export default { content: ['./src/**/*.ts'] };\n" });
    const failure = await failed(buildWithoutTailwind(packDir));
    expect(failure).toContain('tailwind.config.ts');
  });
});
