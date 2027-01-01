// Which of the installed programs is an agent's, where a computer has more than one
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { claude } from '#features/agents/be/providers/claude-code/program.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import { findProgram } from '#features/code/be/utils/find-program.ts';

const isWindows = process.platform === 'win32';

/** A home with these programs in it, and nothing else */
function homeWith(...programs: string[]): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'programs-'));
  for (const name of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']) vi.stubEnv(name, home);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true });
  });
  for (const program of programs) {
    fs.mkdirSync(path.dirname(path.join(home, program)), { recursive: true });
    fs.writeFileSync(path.join(home, program), '');
  }
  return home;
}

it.each([
  {
    agent: claude,
    own: isWindows ? '.local/bin/claude.exe' : '.local/bin/claude',
    other: isWindows ? 'npm/claude.cmd' : '.nvm/versions/node/v24.0.0/bin/claude',
  },
  {
    agent: codex,
    own: isWindows ? 'Programs/OpenAI/Codex/bin/codex.exe' : '.local/bin/codex',
    other: isWindows ? 'npm/codex.cmd' : '.nvm/versions/node/v24.0.0/bin/codex',
  },
])("is the one that $agent.name's own installer keeps up to date, before any other", ({ agent, own, other }) => {
  const home = homeWith(other, own);
  expect(findProgram(agent.program)).toBe(path.join(home, own));
});

it('is no Claude Code that an installer of before left behind, which nothing updates', () => {
  const left = '.claude/local/claude';
  const home = homeWith(left);
  expect(findProgram(claude.program)).not.toBe(path.join(home, left));
});
