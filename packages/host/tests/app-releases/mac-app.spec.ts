// An installed app as the system has it: with the real `codesign` over bundles that are signed without a certificate.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  assertSigned,
  firstRequirement,
  holdAppPlace,
  installedVersion,
  processesOf,
  requirementOf,
} from '../../src/app-releases/index.ts';
import { stagingDirName } from '../../src/replace-dir.ts';
import { writeApp } from '../../src/testing/app-bundles.ts';

const isMac = process.platform === 'darwin';

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-app-'));
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

describe.skipIf(!isMac)('installedVersion', () => {
  it('reads the version out of the bundle', () => {
    expect(installedVersion(writeApp(folder, { version: '0.4.1' }))).toBe('0.4.1');
  });

  // Nothing installed is the ordinary first run, so it answers "none" rather than throwing
  it('answers nothing for an app that is not there', () => {
    expect(installedVersion(path.join(folder, 'apack.app'))).toBeNull();
  });

  // One that can't be read is there all the same: `apack install` asks for --replace, and `upgrade` refuses it
  it('answers nothing for a bundle with an unreadable plist', () => {
    const app = writeApp(folder, { version: '0.4.1' });
    fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), 'not a plist');

    expect(installedVersion(app)).toBeNull();
  });
});

describe.skipIf(!isMac)('who signed an app', () => {
  /** Another version of the app, by itself in a folder */
  const another = (name: string, app: Parameters<typeof writeApp>[1]) => writeApp(fs.mkdtempSync(path.join(folder, name)), app);

  it('lets a next version of the same signer through, and no other', async () => {
    const requirement = await requirementOf(writeApp(folder, { version: '0.4.0' }));
    expect(requirement).toBe('identifier "dev.apack.app" and info[SignedBy] = apack');

    await expect(assertSigned(another('same', { version: '0.4.1' }), requirement!)).resolves.toBeUndefined();
    for (const [name, app] of [
      ['other', { version: '0.4.1', signer: 'somebody else' }],
      ['nobody', { version: '0.4.1', signer: null }],
      ['beta', { version: '0.4.1', channel: 'beta' }],
    ] as const) {
      await expect(assertSigned(another(name, app), requirement!), name).rejects.toThrow("isn't signed by who signed the app it is for");
    }
  });

  it('refuses one that was changed after it was signed', async () => {
    const requirement = await requirementOf(writeApp(folder, { version: '0.4.0' }));
    const changed = another('changed', { version: '0.4.1' });
    fs.appendFileSync(path.join(changed, 'Contents', 'MacOS', 'apack'), 'echo more\n');

    await expect(assertSigned(changed, requirement!)).rejects.toThrow("isn't signed by who signed the app it is for");
  });

  it('has nothing to hold a next version to where nobody signed the app', async () => {
    expect(await requirementOf(writeApp(folder, { version: '0.4.0', signer: null }))).toBeUndefined();
    // What codesign prints of an ad-hoc signature, which every local build on Apple silicon has
    const adHoc = async () => 'host => anchor apple\n# designated => cdhash H"81f18ddc7aa5f3b5f8c2b03bc02655bd66c7bae1"\n';
    expect(await requirementOf('/Applications/apack.app', adHoc)).toBeUndefined();
  });

  it('reads the requirement of an app that Apple knows the signer of', async () => {
    const said =
      'identifier "dev.apack.app" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */ and certificate leaf[subject.OU] = ABCDE12345';
    expect(await requirementOf('/Applications/apack.app', async () => `designated => ${said}\n`)).toBe(said);
  });

  // Without a certificate no app passes it, so what can be seen here is that macOS understands it and says no
  it('holds a first copy to what macOS asks of any app from outside its store', async () => {
    const refusal = await assertSigned(writeApp(folder, { version: '0.4.0' }), firstRequirement('production')).catch(
      (error: Error) => error,
    );

    expect((refusal as Error).cause).toMatchObject({
      code: 3,
      stderr: expect.stringContaining('failed to satisfy specified code requirement'),
    });
  });
});

it('counts what runs from a bundle, but for the broker that keeps a terminal', async () => {
  const beta = '/Applications/apack Beta.app/Contents';
  const printed = [
    `  101     1 ${beta}/MacOS/apack Beta`,
    `  102   101 ${beta}/Frameworks/apack Beta Helper (Renderer).app/Contents/MacOS/apack Beta Helper (Renderer) --type=renderer`,
    `  103     1 ${beta}/Resources/app/node_modules/@apackdev/terminal-darwin-arm64/apack-terminal serve --socket /tmp/apack/1.sock`,
    `  104    90 ${beta}/MacOS/apack Beta ${beta}/Resources/app/packages/tools/dist/package/bin/apack.mjs doctor`,
    '  105     1 /Applications/apack.app/Contents/MacOS/apack',
    '  106    90 grep /Applications/apack Beta.app/Contents/',
    '',
  ].join('\n');

  const found = await processesOf('/Applications/apack Beta.app', async () => printed);

  expect(found.map(({ pid, parentPid }) => [pid, parentPid])).toEqual([
    [101, 1],
    [102, 101],
    [104, 90],
  ]);
});

describe('holdAppPlace', () => {
  const inFolder = () => fs.readdirSync(folder);

  it('is held by one at a time, for one app', () => {
    const app = path.join(folder, 'apack.app');
    using _held = holdAppPlace(app, 'apack upgrade');

    expect(() => holdAppPlace(app, 'an update')).toThrow(/Another app operation is running: apack upgrade \(pid \d+\)/);
    holdAppPlace(path.join(folder, 'apack Beta.app'), 'an update').release();
  });

  it('puts back an app that was set aside when the swap was cut short, and deletes what else was left', () => {
    const app = path.join(folder, 'apack.app');
    const leave = (kind: 'installing' | 'previous' | 'retired', id = 'apack.app') => {
      const left = path.join(folder, stagingDirName(id, kind));
      fs.mkdirSync(left);
      fs.writeFileSync(path.join(left, 'is'), kind);
      return path.basename(left);
    };
    leave('previous');
    leave('installing');
    leave('retired');
    const others = leave('installing', 'apack Beta.app');

    holdAppPlace(app, 'an update').release();

    expect(inFolder().toSorted()).toEqual([others, 'apack.app'].toSorted());
    expect(fs.readFileSync(path.join(app, 'is'), 'utf8')).toBe('previous');
  });
});
