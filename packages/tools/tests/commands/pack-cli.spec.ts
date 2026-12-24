import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { PACK_LAYOUT } from '@apackdev/host/packs';
import { writeBuild } from '@apackdev/host/testing/builds';
import { SEALED } from '../_support/sealed-pack.ts';

let tmpDir: string;
let previousEnvironment: { channel?: string; userDataDir?: string; hostRoot?: string; hostExecutable?: string };

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-cli-test-'));
  previousEnvironment = {
    channel: process.env.APACK_CLI_CHANNEL,
    userDataDir: process.env.APACK_USER_DATA_DIR,
    hostRoot: process.env.APACK_HOST_ROOT,
    hostExecutable: process.env.APACK_HOST_EXECUTABLE,
  };
  process.env.APACK_CLI_CHANNEL = 'test';
  process.env.APACK_USER_DATA_DIR = path.join(tmpDir, 'app-data');
  process.env.APACK_HOST_ROOT = path.join(tmpDir, 'host');
  delete process.env.APACK_HOST_EXECUTABLE;
  fs.mkdirSync(path.join(tmpDir, 'host', 'packages'), { recursive: true });
});

afterEach(() => {
  for (const [key, value] of [
    ['APACK_CLI_CHANNEL', previousEnvironment.channel],
    ['APACK_USER_DATA_DIR', previousEnvironment.userDataDir],
    ['APACK_HOST_ROOT', previousEnvironment.hostRoot],
    ['APACK_HOST_EXECUTABLE', previousEnvironment.hostExecutable],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('pack CLI: init', () => {
  // Nothing is left behind: a folder of that name would refuse the next try
  it.each(['Invalid_Name', 'demo-', 'demo--pack'])('rejects the pack name %s without creating its folder', async (name) => {
    const { init } = await import('../../src/commands/init.ts');

    const origCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await expect(init([name])).rejects.toThrow(/lowercase alphanumeric/);
      expect(fs.existsSync(path.join(tmpDir, name))).toBe(false);
    } finally {
      process.chdir(origCwd);
    }
  });

  it('rejects if directory already exists', async () => {
    const { init } = await import('../../src/commands/init.ts');

    fs.mkdirSync(path.join(tmpDir, 'exists'));

    const origCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await expect(init(['exists'])).rejects.toThrow(/already exists/);
    } finally {
      process.chdir(origCwd);
    }
  });
});

describe('pack CLI: install', () => {
  it('install with no args returns without throwing (prints help)', async () => {
    const { install } = await import('../../src/commands/pack-install.ts');
    await expect(install([])).resolves.toBeUndefined();
  });

  // A bare name resolves through a registry that doesn't exist, so offering one is offering an error
  it('lists only the sources it can install from', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { install } = await import('../../src/commands/pack-install.ts');
    await install(['--help']);
    const help = log.mock.calls.flat().join('\n');
    log.mockRestore();
    expect(help).toContain('owner/repo[@tag]');
    expect(help).not.toMatch(/registry/i);
  });

  it('installPackFromLocal throws on nonexistent path', async () => {
    const { installPackFromLocal } = await import('@apackdev/host/packs');
    await expect(installPackFromLocal('/nonexistent/path')).rejects.toThrow(/Path not found/);
  });

  it('refuses a build whose manifest is none, a pack that is not built, and a folder with neither', async () => {
    const { install } = await import('../../src/commands/pack-install.ts');
    const source = path.join(tmpDir, 'pack');
    fs.mkdirSync(source);
    await expect(install([source])).rejects.toThrow(
      /^There's no pack in .*: it has neither a pack\.ts nor the apack\.json of a built pack$/,
    );

    fs.writeFileSync(path.join(source, 'pack.ts'), '');
    await expect(install([source])).rejects.toThrow(/is not built\. Run "apack pack build" first/);

    writeBuild(path.join(source, 'dist'), SEALED);
    fs.writeFileSync(path.join(source, 'dist/apack.json'), JSON.stringify({ ...SEALED, id: 'INVALID_ID' }));
    await expect(install([source])).rejects.toThrow(/apack\.json isn't a pack's manifest: The pack "INVALID_ID" has to be named/);
  });

  it('refuses symlinks in built output before replacing the installed copy', async () => {
    const { installPackFromLocal } = await import('@apackdev/host/packs');

    const sourceDir = path.join(tmpDir, 'symlink-pack');
    writeBuild(path.join(sourceDir, 'dist'), SEALED);
    const packsDir = path.join(tmpDir, 'packs');
    const installed = await installPackFromLocal(sourceDir, packsDir);
    const entry = path.join(installed.dir, PACK_LAYOUT.runtimeEntry);
    const before = fs.readFileSync(entry, 'utf8');

    const outsideFile = path.join(tmpDir, 'secret.txt');
    fs.writeFileSync(outsideFile, 'secret data');
    fs.symlinkSync(outsideFile, path.join(sourceDir, 'dist', 'runtime', 'link.txt'));

    expect(fs.lstatSync(path.join(sourceDir, 'dist', 'runtime', 'link.txt')).isSymbolicLink()).toBe(true);

    const beforePlace = vi.fn();
    await expect(installPackFromLocal(sourceDir, packsDir, { beforePlace })).rejects.toThrow('symbolic link: runtime/link.txt');
    expect(beforePlace).not.toHaveBeenCalled();
    expect(fs.readFileSync(entry, 'utf8')).toBe(before);
    expect(fs.existsSync(path.join(installed.dir, 'runtime', 'link.txt'))).toBe(false);
  });

  it('installs from a zip file', async () => {
    const { installPackFromLocal } = await import('@apackdev/host/packs');

    const sourceDir = path.join(tmpDir, 'zip-source');
    writeBuild(path.join(sourceDir, 'dist'), SEALED);

    const zipPath = path.join(tmpDir, 'pack.zip');
    try {
      await execFileWhileWorking('zip', ['-r', zipPath, '.'], { cwd: sourceDir });
    } catch {
      console.log('zip command not available, skipping zip install test');
      return;
    }

    const packsDir = path.join(tmpDir, 'packs');
    const result = await installPackFromLocal(zipPath, packsDir);

    const installedDir = result.dir;
    expect(fs.existsSync(installedDir)).toBe(true);
    expect(fs.existsSync(path.join(installedDir, 'apack.json'))).toBe(true);
    expect(fs.existsSync(path.join(installedDir, 'runtime', 'index.cjs'))).toBe(true);
  });
});

it('pack installation refuses removed or misspelled target flags before changing data', async () => {
  const { install } = await import('../../src/commands/pack-install.ts');
  const { uninstall } = await import('../../src/commands/pack-uninstall.ts');
  for (const flag of ['--dev', '-b', '--channel', '--typo']) {
    await expect(install(['demo', flag])).rejects.toThrow(/Usage|not a pack host selector/);
    await expect(uninstall(['demo', flag])).rejects.toThrow('Usage');
  }
});
