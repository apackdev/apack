// Which of the installed programs is an agent's, where a computer has more than one
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, vi } from 'vitest';
import { claude } from '#features/agents/be/providers/claude-code/program.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import { findProgram } from '#features/code/be/utils/find-program.ts';

const isWindows = process.platform === 'win32';

it.each([
  { agent: claude, own: isWindows ? '.local/bin/claude.exe' : '.local/bin/claude', other: '.claude/local/claude' },
  {
    agent: codex,
    own: isWindows ? 'Programs/OpenAI/Codex/bin/codex.exe' : '.local/bin/codex',
    other: isWindows ? 'npm/codex.cmd' : '.nvm/versions/node/v24.0.0/bin/codex',
  },
])("is the one that $agent.name's own installer keeps up to date, before any other", ({ agent, own, other }) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'programs-'));
  for (const name of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']) vi.stubEnv(name, home);
  try {
    for (const name of [other, own]) {
      fs.mkdirSync(path.dirname(path.join(home, name)), { recursive: true });
      fs.writeFileSync(path.join(home, name), '');
    }
    expect(findProgram(agent.program)).toBe(path.join(home, own));
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true });
  }
});
