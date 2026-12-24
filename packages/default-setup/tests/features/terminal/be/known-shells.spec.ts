// Which shells this machine will start.
//
// The machine is asked, and not a list written here: a shell that such a list refuses falls back to `$SHELL`, which
// is the refused value itself wherever the user's login shell is not on the list. A check whose remedy is the value
// it refused cannot change an outcome.
//
// It matters because a restored terminal spawns the `shell` its row holds, and a row is data — a console on the
// data writes one, `apack db exec` writes one, and restoring a backup replaces them all. "Restore a backup someone
// sent you" is enough to turn a stored string into an executable at the next boot.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { defaultShell, listedShells, shellIsKnown, shellToStart, submitFor } from '#features/terminal/be/known-shells.ts';

const POSIX: NodeJS.Platform = 'darwin';
const LISTED = ['/bin/sh', '/bin/zsh', '/opt/homebrew/bin/fish'];
const env = { SHELL: '/bin/zsh' } as NodeJS.ProcessEnv;
const on = { platform: POSIX, env, listed: LISTED };

describe('the shell a terminal starts', () => {
  it('refuses a shell this machine does not list, and falls back to something else', () => {
    const chosen = shellToStart('/tmp/payload.sh', on);

    // The whole of it: the fallback is a *different* value from the one refused
    expect(chosen).toEqual({ shell: '/bin/zsh', refused: '/tmp/payload.sh' });
    expect(chosen.shell).not.toBe(chosen.refused);
  });

  it('starts a shell the system lists, whoever asked for it', () => {
    // `/etc/shells` is what `chsh` validates against, so fish and a Homebrew bash are covered without
    // anyone enumerating them — and the answer moves when the user installs a shell, not when this is edited
    expect(shellToStart('/opt/homebrew/bin/fish', on)).toEqual({ shell: '/opt/homebrew/bin/fish' });
  });

  it("starts the user's own shell even when the system does not list it", () => {
    // A login shell the OS gave them is theirs by definition; refusing it would be refusing their machine
    expect(shellToStart('/usr/local/bin/nu', { ...on, env: { SHELL: '/usr/local/bin/nu' } as NodeJS.ProcessEnv })).toEqual({
      shell: '/usr/local/bin/nu',
    });
  });

  it('takes the default when nothing was asked for', () => {
    expect(shellToStart(undefined, on)).toEqual({ shell: '/bin/zsh' });
    expect(shellToStart('   ', on)).toEqual({ shell: '/bin/zsh' });
  });

  it('does not match on a basename, so a lookalike beside it is still refused', () => {
    // Matched by `path.basename`, `/tmp/zsh` would pass as `zsh`
    expect(shellIsKnown('/tmp/zsh', on)).toBe(false);
    expect(shellIsKnown('zsh', on)).toBe(false);
  });

  describe('on Windows, where there is no /etc/shells to ask', () => {
    // What a stock Windows Server 2025 image has, read off one on 2026-11-07: PowerShell 5.1 and cmd in
    // System32, `wsl.exe` beside them, and no `pwsh.exe` or `bash.exe` — those are separate installs
    const installed: Record<string, string> = {
      'powershell.exe': 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      'cmd.exe': 'C:\\Windows\\system32\\cmd.exe',
      'wsl.exe': 'C:\\Windows\\system32\\wsl.exe',
    };
    const windows = {
      platform: 'win32' as NodeJS.Platform,
      env: {} as NodeJS.ProcessEnv,
      listed: [],
      resolve: (name: string) => installed[name],
    };

    it('starts a shell this machine has, by name', () => {
      expect(shellToStart('powershell.exe', windows)).toEqual({ shell: 'powershell.exe' });
      expect(shellToStart('cmd.exe', windows)).toEqual({ shell: 'cmd.exe' });
      expect(shellToStart('wsl.exe', windows)).toEqual({ shell: 'wsl.exe' });
    });

    it('refuses a shell this machine does not have, rather than quietly giving another', () => {
      // Whoever asked for `pwsh.exe` would otherwise be given PowerShell 5.1 without a word
      expect(shellToStart('pwsh.exe', windows).refused).toBe('pwsh.exe');
      expect(shellToStart('bash.exe', windows).refused).toBe('bash.exe');
    });

    it('starts one it does have once it is installed, with nothing here to edit', () => {
      const withPwsh = { ...windows, resolve: (name: string) => ({ ...installed, 'pwsh.exe': 'C:\\pwsh\\pwsh.exe' })[name] };
      expect(shellToStart('pwsh.exe', withPwsh)).toEqual({ shell: 'pwsh.exe' });
    });

    it('refuses a lookalike of a real one, at another path', () => {
      expect(shellToStart('C:\\evil\\cmd.exe', windows).refused).toBe('C:\\evil\\cmd.exe');
      expect(shellToStart('C:\\evil.bat', windows).refused).toBe('C:\\evil.bat');
    });

    it('starts one named by its real full path', () => {
      expect(shellToStart(installed['cmd.exe']!, windows)).toEqual({ shell: installed['cmd.exe'] });
    });
  });

  it('reads the real /etc/shells, so the derivation has a subject on this machine', () => {
    // A rule over a file nobody reads is a rule over nothing: on any POSIX machine this file exists and
    // holds at least one shell, and the case says so rather than passing over an empty list
    if (process.platform === 'win32') return;
    const listed = listedShells();
    expect(listed.length, '/etc/shells held nothing, so the check has no subject here').toBeGreaterThan(0);
    expect(listed.every((shell) => shell.startsWith('/'))).toBe(true);
    expect(
      listed.some((shell) => shell.includes('#')),
      'a comment reached the list',
    ).toBe(false);
  });

  it('answers the platform default where there is no $SHELL', () => {
    expect(defaultShell('darwin', {} as NodeJS.ProcessEnv)).toBe('/bin/sh');
    expect(defaultShell('win32', {} as NodeJS.ProcessEnv)).toBe('powershell.exe');
  });
});

// What ends a line that is typed for the person, which belongs to the shell and not to the window typing into it.
describe('what ends a typed line', () => {
  it('is what the Enter key sends, on every system but Windows', () => {
    for (const shell of ['/bin/zsh', '/bin/sh', '/usr/local/bin/pwsh', '/bin/cmd']) {
      expect(submitFor(shell, 'darwin'), shell).toBe('\r');
      expect(submitFor(shell, 'linux'), shell).toBe('\r');
    }
  });

  it('is that for PowerShell on Windows too, and a newline more for every other shell there', () => {
    expect(submitFor('powershell.exe', 'win32')).toBe('\r');
    expect(submitFor('pwsh.exe', 'win32')).toBe('\r');
    expect(submitFor('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'win32')).toBe('\r');
    expect(submitFor('cmd.exe', 'win32')).toBe('\r\n');
    expect(submitFor('bash.exe', 'win32')).toBe('\r\n');
  });

  it('is that on a target, whose shell nobody here knows, also from Windows', () => {
    expect(submitFor('', 'win32')).toBe('\r');
    expect(submitFor('', 'darwin')).toBe('\r');
  });

  /**
   * Typed at a real shell, on a terminal of its own that `script` gives it, whose person has Ctrl+J type another command.
   * On a Mac alone: elsewhere `script` takes other arguments.
   */
  it.skipIf(process.platform !== 'darwin').each([
    { shell: '/bin/zsh', startup: '.zshrc', ctrlJ: `bindkey -s '^J' '^Uecho other^M'`, args: ['-i'] },
    { shell: '/bin/bash', startup: '.bashrc', ctrlJ: `bind '"\\C-j": "\\C-uecho other\\C-m"'`, args: ['--noprofile', '-i'] },
  ])('has $shell run the line, whatever Ctrl+J does there', async ({ shell, startup, ctrlJ, args }) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-typed-line-'));
    fs.writeFileSync(path.join(home, startup), `${ctrlJ}\nPS1='ready> '\n`);
    // Through `cat`, since `script` takes a file or a pipe, and what Node gives a child to read from is a socket
    const typed = spawn('/bin/sh', ['-c', 'cat | script -q /dev/null "$0" "$@"', shell, ...args], {
      cwd: home,
      env: { HOME: home, PATH: process.env.PATH, TERM: 'dumb' },
    });
    const ended = once(typed, 'exit');
    let screen = '';
    typed.stdout.on('data', (printed) => (screen += printed));
    try {
      // Not before its prompt is there: until then the terminal makes a `\n` of either
      await settles(() => expect(screen).toContain('ready> '));
      typed.stdin.write(`echo $((6 * 7))${submitFor(shell)}`);
      await settles(() => expect(screen).toMatch(/^(?:42|other)\r\n[^]*ready> /m));
      expect(screen).toMatch(/^42\r\n/m);
    } finally {
      typed.stdin.end('exit\r');
      await ended;
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
