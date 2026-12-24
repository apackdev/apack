// What a build reads that can change, which is what says whether a pack's `dist` is still its sources' output, and what a
// build must not have used. Whether a `dist` is current is `packages/tools/tests/testing/prebuilt-pack.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { changedPackBuildInputs, packBuildInputsHash, readPackBuildInputs, untrackedReads } from '../../src/build/pack-receipt.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
}

/**
 * A pack in a folder where packages are installed, as npm records them, beside a checkout it links two of its packages
 * from, both built: the SDK and the tools
 */
function linkedPack(): { root: string; pack: string; sdk: string } {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-receipt-')));
  roots.push(root);
  write(root, {
    'work/pack/apack.json': '{}',
    'work/pack/src/entry.ts': 'entry',
    'work/node_modules/.package-lock.json': '{"packages":{}}',
    'work/node_modules/installed/index.js': 'installed',
    'checkout/sdk/package.json': '{"name":"@apackdev/sdk"}',
    'checkout/sdk/src/index.ts': 'source',
    'checkout/sdk/dist/index.js': 'built',
    'checkout/tools/package.json': '{"name":"@apackdev/tools"}',
    'checkout/tools/dist/package/dist/cli.js': 'built',
    'checkout/tools/dist/package/dist/testing/index.js': 'built',
  });
  fs.mkdirSync(path.join(root, 'work/node_modules/@apackdev'));
  for (const name of ['sdk', 'tools']) {
    fs.symlinkSync(path.join(root, 'checkout', name), path.join(root, 'work/node_modules/@apackdev', name), 'dir');
  }
  return { root, pack: path.join(root, 'work/pack'), sdk: path.join(root, 'checkout/sdk') };
}

describe('what a pack is built from', () => {
  it('is the same wherever the pack is, and tells which file or package moved', () => {
    const { root, pack } = linkedPack();
    const before = readPackBuildInputs(pack);
    expect(packBuildInputsHash(readPackBuildInputs(linkedPack().pack))).toBe(packBuildInputsHash(before));

    const changed = (file: string, content: string) => {
      const previous = fs.readFileSync(path.join(root, file), 'utf8');
      write(root, { [file]: content });
      const after = readPackBuildInputs(pack);
      write(root, { [file]: previous });
      expect(packBuildInputsHash(after) === packBuildInputsHash(before), file).toBe(changedPackBuildInputs(before, after).length === 0);
      return changedPackBuildInputs(before, after);
    };
    expect(changed('work/pack/src/entry.ts', 'edited')).toEqual(['src/entry.ts']);
    // What npm says it installed, and what a checkout built of a package that is linked instead
    expect(changed('work/node_modules/.package-lock.json', '{"packages":{"installed":{}}}')).toEqual(['the installed packages']);
    expect(changed('checkout/sdk/dist/index.js', 'built again')).toEqual(['the installed packages']);
    expect(changed('checkout/sdk/package.json', '{"name":"@apackdev/sdk","exports":{}}')).toEqual(['the installed packages']);
    expect(changed('checkout/tools/dist/package/dist/cli.js', 'built again')).toEqual(['the installed packages']);
    // A build reads a linked package's output rather than its source, and nothing of what a pack is tested with
    expect(changed('checkout/sdk/src/index.ts', 'edited')).toEqual([]);
    expect(changed('checkout/tools/dist/package/dist/testing/index.js', 'built again')).toEqual([]);
  });

  it('can be read of a pack with no packages installed', () => {
    const { root, pack } = linkedPack();
    const installed = readPackBuildInputs(pack);
    fs.rmSync(path.join(root, 'work/node_modules'), { recursive: true });
    expect(changedPackBuildInputs(installed, readPackBuildInputs(pack))).toEqual(['the installed packages']);
  });
});

describe('a file a build used', () => {
  it('is one a later change to would be noticed', () => {
    const { root, pack, sdk } = linkedPack();
    write(pack, { 'src/__generated__/ears.ts': 'generated' });
    const read = [
      'src/entry.ts',
      'src/__generated__/ears.ts',
      '../node_modules/installed/index.js',
      '../node_modules/@apackdev/sdk/dist/index.js',
    ].map((file) => path.join(pack, file));
    const linked = [path.join(sdk, 'dist/index.js'), path.join(sdk, 'package.json')];
    // A bundler names the modules it made up beside the files, some of them by an absolute path
    const madeUp = ['\0virtual:entry', 'virtual:entry', path.join(root, 'made/up.ts')];
    expect(untrackedReads(pack, readPackBuildInputs(pack), [...read, ...linked, ...madeUp])).toEqual([]);
  });

  it('is named when it is outside the pack, or in a folder of it that holds no sources', () => {
    const { root, pack, sdk } = linkedPack();
    write(root, { 'work/shared.ts': 'shared', 'work/pack/tests/fixture.ts': 'fixture', 'work/pack/drive/look.ts': 'look' });
    const read = [
      path.join(root, 'work/shared.ts'),
      path.join(pack, 'tests/fixture.ts'),
      path.join(pack, 'drive/look.ts'),
      path.join(pack, 'src/entry.ts'),
      path.join(sdk, 'src/index.ts'),
    ];
    expect(untrackedReads(pack, readPackBuildInputs(pack), read)).toEqual([
      '../../checkout/sdk/src/index.ts',
      '../shared.ts',
      'drive/look.ts',
      'tests/fixture.ts',
    ]);
  });

  it('is one of the pack when a link in the pack leads to it, whichever way it was named', () => {
    const { root, pack } = linkedPack();
    write(root, { 'shared/words.ts': 'words' });
    fs.symlinkSync(path.join(root, 'shared'), path.join(pack, 'src/shared'), 'dir');
    const read = [path.join(root, 'shared/words.ts'), path.join(pack, 'src/shared/words.ts')];
    expect(untrackedReads(pack, readPackBuildInputs(pack), read)).toEqual([]);
  });
});
