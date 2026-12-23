// For scripts written against `services`: src/content/actions, src/content/flows, src/content/prompts, src/extensions/steps, src/features/actions, src/features/brain. Goes with the last of them
import type { IdOf } from '@apackdev/sdk/define';
import type {
  HostSurfaceEvents,
  HostSystemEvents,
  IncomingOnlyEventsOf,
  OutgoingEventsOf,
  TypedSendToSurface,
  TypedSendToWindow,
  TypedTell,
} from '@apackdev/sdk/events';
import type { Logger } from '@apackdev/sdk/logger';
import { type AppServices, scriptServices, type SecretsService } from '@apackdev/sdk/services';
import type { Contract as ActionsSystem } from '#features/actions/be/contract.ts';
import type { actionService } from '#features/actions/be/services/action.ts';
import type { Contract as BrainSystem } from '#features/brain/be/contract.ts';
import type { Contract as CodeSystem } from '#features/code/be/contract.ts';
import type { cliService } from '#features/code/be/services/cli.ts';
import type { codexService } from '#features/code/be/services/codex/index.ts';
import type { githubService } from '#features/code/be/services/github.ts';
import type { Contract as DatabaseSystem } from '#features/database/be/contract.ts';
import type { databaseService } from '#features/database/be/services/database.ts';
import type { Contract as FlowsSystem } from '#features/flows/be/contract.ts';
import type { Contract as LibrarySystem } from '#features/library/be/contract.ts';
import type { libraryService } from '#features/library/be/services/library.ts';
import type { Contract as LogsSystem } from '#features/logs/be/contract.ts';
import type { Contract as NotesSystem } from '#features/notes/be/contract.ts';
import type { Contract as PromptsSystem } from '#features/prompts/be/contract.ts';
import type { promptService } from '#features/prompts/be/services/prompt.ts';
import type { Contract as SourceControlSystem } from '#features/sourceControl/be/contract.ts';
import type { Contract as TerminalSystem } from '#features/terminal/be/contract.ts';
import type { Contract as ThreadsSystem } from '#features/threads/be/contract.ts';
import type { artifactService } from '#features/threads/be/services/artifact.ts';
import type { chatService } from '#features/threads/be/services/chat.ts';
import type { threadsService } from '#features/threads/be/services/threads.ts';
import { packId } from '#generated/ref.ts';
import type { scriptRepositories } from './repositories.ts';

/** An entity's id, as scripts say it */
export type EntityId = IdOf;

// What each feature takes and shows, as its system's contract has it. Not `PackNet`: the action editor is given these types as
// text, which would then hold every feature of the pack whole
interface Systems {
  threads: ThreadsSystem;
  code: CodeSystem;
  sourceControl: SourceControlSystem;
  terminal: TerminalSystem;
  notes: NotesSystem;
  library: LibrarySystem;
  flows: FlowsSystem;
  actions: ActionsSystem;
  prompts: PromptsSystem;
  brain: BrainSystem;
  database: DatabaseSystem;
  logs: LogsSystem;
}
/**
 * What a surface takes from others than its own system, by name. What each of these holds is in the surface's contract, which is
 * its frontend's own
 */
interface Asked {
  threads: 'SELECT_ARTIFACT' | 'OPEN_THREAD_CHAT' | 'VIEW_THREAD' | 'SELECT_THREAD' | 'VIEW_DASHBOARD';
  code:
    | 'repository.CHANGED'
    | 'commit.MESSAGE_GENERATION'
    | 'terminal.CREATED'
    | 'terminal.CLIPBOARD'
    | 'terminal.BELL'
    | 'terminal.NOTIFIED'
    | 'terminal.PROGRESS'
    | 'terminal.TITLED'
    | 'terminal.CLOSED'
    | 'terminal.CRASHED'
    | 'terminal.RESIZED'
    | 'terminal.RESTARTED'
    | 'terminal.RENAMED'
    | 'terminal.CWD_CHANGED'
    | 'terminal.KEPT'
    | 'terminal.STATUS'
    | 'SELECT_PANEL'
    | 'terminal.CREATE'
    | 'explorer.SET_BASE_DIRECTORY'
    | 'codeActions.OPEN_ACTION'
    | 'codePrompts.OPEN_PROMPT';
  notes: 'NOTE.OPEN';
  library: 'EDIT_DOCUMENT' | 'NAVIGATE_TO_FOLDER';
  flows: 'FLOW.SELECT' | 'NODE.DOUBLE_CLICK' | 'NODE.REVEAL';
  actions: 'ACTION.CREATE' | 'ACTION.UPDATE_INPUT' | 'ACTION.UPDATE_LABEL' | 'ACTION.DELETE' | 'ACTION.CREATE_INLINE' | 'ACTION.SELECT';
  prompts: 'PROMPT.UPDATE_INPUTS' | 'PROMPT.UPDATE_LABEL' | 'PROMPT.DELETE' | 'PROMPT.CREATE_INLINE' | 'PROMPT.SELECT';
  database: 'VIEW_BACKUP';
  logs: 'LOG_ADDED';
}
/** By the name a script calls a feature: `default-setup/<feature>`, and the host's as `host/<feature>` */
type Taken = HostSystemEvents & { [Id in keyof Systems as `default-setup/${Id}`]: IncomingOnlyEventsOf<Systems[Id]> };
type Shown = HostSurfaceEvents & {
  [Id in keyof Systems as `default-setup/${Id}`]:
    | OutgoingEventsOf<Systems[Id]>
    | (Id extends keyof Asked ? { type: Asked[Id]; [field: string]: unknown } : never);
};

/** What a script is handed as `services` */
export type Services = Omit<AppServices, 'secrets'> & {
  /** The pack's own are among them, under `own` */
  secrets: SecretsService;
  logger: Logger;
  emitter: {
    broadcast: TypedSendToSurface<Shown>;
    sendToWindow: TypedSendToWindow<Shown>;
    tell: TypedTell<Taken>;
  };
  repository: typeof scriptRepositories;
  chat: typeof chatService;
  artifact: typeof artifactService;
  threads: typeof threadsService;
  cli: typeof cliService;
  codex: typeof codexService;
  github: typeof githubService;
  library: typeof libraryService;
  action: typeof actionService;
  prompt: typeof promptService;
  database: typeof databaseService;
};

/** The services of the script called `label` */
export const servicesForAction = (label: string) => scriptServices({ from: packId, via: `action:${label}` });
