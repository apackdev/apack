// The Codex CLI as a program: what it is called and where it is installed.
import type { AgentIdentity } from '../../programs.ts';

export const codex: AgentIdentity = {
  id: 'codex',
  name: 'Codex',
  program: {
    command: 'codex',
    places: {
      win32: ['%APPDATA%/npm/codex.cmd'],
      unix: ['/opt/homebrew/bin/codex', '/usr/local/bin/codex', '~/.nvm/versions/node/*/bin/codex'],
    },
    install: 'npm install -g @openai/codex',
    signIn: 'codex login',
  },
};
