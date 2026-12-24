// A program of the user's machine: the one they set, else where an installer put it, else what the PATH answers
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { beforeEach, expect, it, vi } from 'vitest';
import { findProgram, type Program } from '#features/code/be/utils/find-program.ts';

let home: string;
beforeEach(({ onTestFinished }) => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'find-program-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
  });
});

/** Puts a file there, as an installer does */
function install(...at: string[]): string {
  const file = path.join(home, ...at);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  return file;
}
const inPlaces = (...places: string[]): Program => ({ command: 'tool', places: { win32: places, unix: places } });

it('is where the user says it is, whether it is there or not', () => {
  install('bin', 'tool');
  expect(findProgram(inPlaces('~/bin/tool'), ' /opt/mine/tool ')).toBe('/opt/mine/tool');
});

it('is in the first place that has it, and is left to the PATH where none does', () => {
  const second = install('second', 'tool');
  const program = inPlaces('~/first/tool', '~/second/tool', '~/third/tool');
  install('third', 'tool');
  expect(findProgram(program)).toBe(second);
  expect(findProgram(program, '  ')).toBe(second);
  fs.rmSync(second);
  fs.rmSync(path.join(home, 'third', 'tool'));
  expect(findProgram(program)).toBe('tool');
});

it('is the newest there is among folders named by a version', () => {
  install('versions', 'v9.11.2', 'bin', 'tool');
  const newest = install('versions', 'v24.2.0', 'bin', 'tool');
  // A newer one that has no such program, and a folder that is no version
  install('versions', 'v25.0.0', 'bin', 'other');
  install('versions', 'zz-current', 'bin', 'tool');
  expect(findProgram(inPlaces('~/versions/*/bin/tool'))).toBe(newest);
  expect(findProgram(inPlaces('~/nowhere/*/bin/tool'))).toBe('tool');
});

it('is where a variable of the machine says, and passes over a place whose variable is not set', () => {
  const there = install('Programs', 'tool.exe');
  vi.stubEnv('LocalAppData', home);
  vi.stubEnv('ProgramFiles(x86)', undefined);
  expect(findProgram(inPlaces('%ProgramFiles(x86)%/tool.exe', '%LocalAppData%/Programs/tool.exe'))).toBe(there);
});
