// The Codex CLI as a program: what it is called and where it is installed.
import type { AgentIdentity } from '../../programs.ts';

export const codex: AgentIdentity = {
  id: 'codex',
  name: 'Codex',
  program: {
    command: 'codex',
    places: {
      win32: ['%LOCALAPPDATA%/Programs/OpenAI/Codex/bin/codex.exe', '%APPDATA%/npm/codex.cmd'],
      unix: ['~/.local/bin/codex', '/opt/homebrew/bin/codex', '/usr/local/bin/codex', '~/.nvm/versions/node/*/bin/codex'],
    },
    oldest: '0.174.0',
    install: 'npm install -g @openai/codex',
    signIn: 'codex login',
  },
};
