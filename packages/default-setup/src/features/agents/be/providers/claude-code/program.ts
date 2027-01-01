// The Claude Code CLI as a program: what it is called, where it is installed, where it keeps its files, how it is talked to,
// and what its environment tells it.
import * as os from 'node:os';
import * as path from 'node:path';
import type { AgentIdentity } from '../../programs.ts';
import type { SessionInput } from '../../provider.ts';

export const claude: AgentIdentity = {
  id: 'claude-code',
  name: 'Claude Code',
  program: {
    command: 'claude',
    places: {
      win32: ['~/.local/bin/claude.exe', '%LOCALAPPDATA%/Programs/claude-code/claude.exe', '%APPDATA%/npm/claude.cmd'],
      unix: ['~/.local/bin/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude', '~/.nvm/versions/node/*/bin/claude'],
    },
    oldest: '2.1.335',
    install: 'npm install -g @anthropic-ai/claude-code',
    signIn: 'claude auth login',
  },
};

/** The folder it keeps the user's settings and all its sessions in */
export const configFolder = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

/** What every conversation is started with: lines of JSON both ways, the reply as it is written, and each tool asked about */
export const STREAMING = [
  '--print',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  '--replay-user-messages',
  // Without it the CLI refuses what it would ask about, and says nothing of it
  '--permission-prompt-tool',
  'stdio',
];

/** What it is told first in one. It answers with what it has where it was started (`Inventory`) */
export const INITIALIZE = { type: 'control_request', request_id: 'initialize', request: { subtype: 'initialize', hooks: {} } };

/**
 * The same, for one that is to ask before it goes by what changed of its settings or its skills. It is to be told no of every
 * change, its user's own too: as it takes up one of them, it reads all of its files anew
 */
export const ASKING_OF_CHANGES = {
  ...INITIALIZE,
  request: { ...INITIALIZE.request, hooks: { ConfigChange: [{ hookCallbackIds: ['changed'] }] } },
};

/** Asks it what it goes by (`SettingsAnswer`), which no line of a turn says all of */
export const WHAT_HOLDS = { subtype: 'get_settings' };

/** Has it go by what is its user's alone, and by nothing that the folder it works in has for it */
export const USER_ALONE = ['--setting-sources', 'user'];

export const sourcesFor = ({ trustsRepository }: Pick<SessionInput, 'trustsRepository'>): string[] => (trustsRepository ? [] : USER_ALONE);

/**
 * Has it use the folders that are added, and go by the skills, commands and agents there. One it is to have for its files alone
 * it is given by a setting (`turn.ts`)
 */
export function foldersFor({ addDirs, filesAlone }: Pick<SessionInput, 'addDirs' | 'filesAlone'>): string[] {
  const folders = addDirs.filter((folder) => !filesAlone.includes(folder));
  return folders.length > 0 ? ['--add-dir', ...folders] : [];
}

/** What it is to go by over all that it finds. It takes one of these alone, so all there is to say is said in it */
export const settingsGiven = (given: { permissions?: object; fastMode?: true; disableAllHooks?: true }): string[] => [
  '--settings',
  JSON.stringify(given),
];

/** Has it run no hooks, for what is no turn: its user's own are for the sessions they work in */
export const NO_HOOKS = settingsGiven({ disableAllHooks: true });

export const claudeEnv = {
  // Its tools are listed to the model from the start. Left to search for them, it finds no `ExitPlanMode` in a session's
  // first turn, and asks for its plan to be approved in prose, which nothing here can answer
  ENABLE_TOOL_SEARCH: 'false',
  // It keeps the files as they were before each turn, which it does by itself only in a terminal: `--rewind-files`
  // refuses without
  CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: 'true',
  // It says when it has nothing left to do: `session_state_changed`
  CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
};
