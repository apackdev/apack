// The Claude Code CLI as a program: what it is called, where it is installed, where it keeps its files, and what its
// environment tells it.
import * as os from 'node:os';
import * as path from 'node:path';
import type { AgentIdentity } from '../../programs.ts';

export const claude: AgentIdentity = {
  id: 'claude-code',
  name: 'Claude Code',
  program: {
    command: 'claude',
    places: {
      win32: ['~/.local/bin/claude.exe', '%LOCALAPPDATA%/Programs/claude-code/claude.exe', '%APPDATA%/npm/claude.cmd'],
      unix: [
        '~/.local/bin/claude',
        '/opt/homebrew/bin/claude',
        '/usr/local/bin/claude',
        '~/.nvm/versions/node/*/bin/claude',
        // Where nothing installs it any more. What is left there gets no updates
        '~/.claude/local/claude',
      ],
    },
    install: 'npm install -g @anthropic-ai/claude-code',
    signIn: 'claude auth login',
  },
};

/** The folder it keeps the user's settings and all its sessions in */
export const configFolder = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

export const claudeEnv = {
  // Its tools are listed to the model from the start. Left to search for them, it finds no `ExitPlanMode` in a session's
  // first turn, and asks for its plan to be approved in prose, which nothing here can answer
  ENABLE_TOOL_SEARCH: 'false',
  // It keeps the files as they were before each turn, which it does by itself only in a terminal: `--rewind-files`
  // refuses without
  CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: 'true',
};
