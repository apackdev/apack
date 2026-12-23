// A window renders what the user wrote, what a model answered and what a pack's frontend built, so what it asks this
// process to open is untrusted whoever asked. These are the two rules that decide, and the app's own links pass them.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shell, resetElectronStub } from './electron-stub.ts';
import { externalUrlProblem, openablePathProblem, openExternalUrl, openFilePath } from '../src/modules/shell-access.ts';

let dir: string;
beforeEach(() => {
  resetElectronStub();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-access-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('a link the user follows', () => {
  // http stays beside https: the terminal links what a dev server prints, and that is the address it prints
  it.each(['https://console.anthropic.com/settings/keys', 'http://localhost:5173/', 'https://discord.gg/JvbHRXcYp6'])(
    'opens %s in the browser',
    async (url) => {
      expect(externalUrlProblem(url)).toBeUndefined();

      await openExternalUrl(url);

      expect(shell.opened).toEqual([url]);
    },
  );

  it.each([
    ['an internal help article', 'https://help.apack.invalid/e2e-fixture/next'],
    ['another scheme, which reaches another program', 'mailto:someone@example.com'],
    ['a file, which the browser is not for', 'file:///etc/passwd'],
    ['a custom scheme a handler would take', 'apack://install?pack=x'],
    ['credentials, which hide the host it opens', 'https://apple.com@evil.example/keys'],
    ['what is not a URL at all', 'javascript:alert(1)//'],
  ])('refuses %s', async (_, url) => {
    expect(externalUrlProblem(url)).toBeDefined();

    await openExternalUrl(url);

    expect(shell.opened).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Refused to open'));
  });

  it('says what it refused without the query, which may carry a token', async () => {
    await openExternalUrl('mailto:someone@example.com?subject=secret');

    expect(console.warn).toHaveBeenCalledWith(expect.not.stringContaining('secret'));
  });
});

describe('a file opened with its default application', () => {
  it('opens a file that is there', async () => {
    const file = path.join(dir, 'notes.md');
    fs.writeFileSync(file, '# hi');

    expect(await openablePathProblem(file)).toBeUndefined();
    await openFilePath(file);

    expect(shell.opened).toEqual([file]);
  });

  // The OS runs these rather than opening them, so a window asking for one is refused whatever it says it is
  const RUNS = 'the system would run it rather than open it';
  it.each([
    'app.command',
    'Thing.app',
    'Installer.pkg',
    'Session.terminal',
    'Build.workflow',
    'link.inetloc',
    'run.TOOL',
    'installer.msi',
    'macro.vbs',
    'page.hta',
    'script.js',
    'keys.reg',
    'shortcut.lnk',
    'panel.cpl',
    'app.msix',
    'entry.desktop',
    'Editor.AppImage',
    'setup.sh',
    'setup.py',
    // Windows drops what trails the name, so it runs `setup.exe`
    'setup.exe.',
    'setup.exe ',
  ])('refuses %s, which the system would run', async (name) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, 'x');

    expect(await openablePathProblem(file)).toBe(RUNS);
    await openFilePath(file);

    expect(shell.opened).toEqual([]);
  });

  it('refuses a link by what it leads to', async () => {
    const target = path.join(dir, 'Thing.app');
    fs.mkdirSync(target);
    const link = path.join(dir, 'notes.md');
    fs.symlinkSync(target, link, 'junction');

    expect(await openablePathProblem(link)).toBe(RUNS);
  });

  // A name that says nothing about the file leaves the system to go by the file: macOS runs an executable one in Terminal
  it.skipIf(process.platform === 'win32')('refuses an executable whose name has no extension, and opens one that only reads', async () => {
    const program = path.join(dir, 'program');
    const readme = path.join(dir, 'README');
    fs.writeFileSync(program, '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(readme, 'hi', { mode: 0o644 });

    expect(await openablePathProblem(program)).toBe(RUNS);
    expect(await openablePathProblem(readme)).toBeUndefined();
  });

  it('opens a folder, executable as every folder is', async () => {
    const folder = path.join(dir, 'project');
    fs.mkdirSync(folder);

    expect(await openablePathProblem(folder)).toBeUndefined();
  });

  it('refuses a path with no file behind it', async () => {
    await openFilePath(path.join(dir, 'gone.md'));

    expect(shell.opened).toEqual([]);
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('there is no such file'));
  });
});
