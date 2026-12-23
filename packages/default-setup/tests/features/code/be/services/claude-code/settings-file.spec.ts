// The user's own Claude Code settings: hooks and permissions live in the same file `/cc-model` and `/cc-config` change
// one key of, so a file that can't be understood is never answered as an empty one
import { chmod, mkdir, mkdtemp, open, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cliService } from '#features/code/be/services/cli.ts';

const { readSettings, writeSettings } = cliService.claudeCode;
let folder: string;
let file: string;

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'claude-settings-')));
  file = join(folder, 'settings.json');
  vi.stubEnv('CLAUDE_CONFIG_DIR', folder);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true, force: true });
});

it('reads a file that is not there as no settings', async () => {
  expect(await readSettings()).toEqual({});
});

it.each([
  ['has a comma too many', '{ "hooks": { "Stop": [] }, }'],
  ['is empty', ''],
  ['holds a list', '[]'],
  ['holds nothing', 'null'],
])('refuses a file that %s, naming it', async (_, text) => {
  await writeFile(file, text);

  await expect(readSettings()).rejects.toThrow(file);
  expect(await readFile(file, 'utf8')).toBe(text);
});

it('refuses a file it is not able to read, naming it', async () => {
  await mkdir(file);

  await expect(readSettings()).rejects.toThrow(file);
});

it('changes one setting and keeps the rest, leaving nothing else in the folder', async () => {
  await writeFile(file, JSON.stringify({ hooks: { Stop: [] }, model: 'opus' }));

  await writeSettings({ ...(await readSettings()), model: 'sonnet' });

  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ hooks: { Stop: [] }, model: 'sonnet' });
  expect(await readdir(folder)).toEqual(['settings.json']);
});

it('puts the new settings in place whole: a reader that has the file open goes on reading the ones it opened', async () => {
  await writeFile(file, '{"model":"opus"}');
  await using reader = await open(file, 'r');

  await writeSettings({ model: 'sonnet' });

  expect(await reader.readFile('utf8')).toBe('{"model":"opus"}');
  expect(await readFile(file, 'utf8')).toContain('sonnet');
});

it.skipIf(process.platform === 'win32')('writes the file a link leads to, and keeps who may read it', async () => {
  const dotfiles = join(folder, 'dotfiles');
  await mkdir(dotfiles);
  await writeFile(join(dotfiles, 'claude.json'), '{}');
  await chmod(join(dotfiles, 'claude.json'), 0o600);
  await symlink(join(dotfiles, 'claude.json'), file);

  await writeSettings({ model: 'opus' });

  expect(JSON.parse(await readFile(join(dotfiles, 'claude.json'), 'utf8'))).toEqual({ model: 'opus' });
  expect((await stat(join(dotfiles, 'claude.json'))).mode & 0o777).toBe(0o600);
  expect(await realpath(file)).toBe(join(dotfiles, 'claude.json'));
});

it.skipIf(process.platform === 'win32')('keeps a file others may write to as it was, though a new file would not be', async () => {
  await writeFile(file, '{}');
  await chmod(file, 0o666);

  await writeSettings({ model: 'opus' });

  expect((await stat(file)).mode & 0o777).toBe(0o666);
});

it('says Claude Code may not be installed when its folder is not there', async () => {
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(folder, 'missing'));

  await expect(writeSettings({ model: 'opus' })).rejects.toThrow('Is Claude Code installed?');
});
