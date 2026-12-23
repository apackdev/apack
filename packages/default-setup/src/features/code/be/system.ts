import { featureSettings } from '#generated/settings.ts';
/**
 * Directory State Management:
 *
 * State:
 * - baseDirectory: Root workspace directory (project root)
 * - openedDirectory: Folder the user opened (what the repository picker lists)
 * - Parent broadcasts directory changes to all children
 *
 * Persistence (saved to settings):
 * - baseDirectory: Current base directory (tracked automatically on navigation)
 * - defaultBaseDirectory: User's explicit preferred default (set via settings UI)
 *
 * Priority on startup:
 *   defaultBaseDirectory > baseDirectory > first workspace project > null
 */
import type { Contract } from './contract.ts';
import type { AppSettings } from '@apackdev/sdk/types';
import { services } from '#generated/services.ts';
import { state, type PackNet } from '#generated/state.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents, StateMatchesContract } from '@apackdev/sdk/framework';
import { answered, type Answered, type AskScope, type Outcome, type Read } from '@apackdev/state';
import { clearCliPathCache, isCliName, testCli, type CliName } from './utils/resolve-cli.ts';
import { createLogger } from '@apackdev/sdk/logger';

// The child systems, whose events and asks the contract declares
import { explorerSystem } from './features/explorer.ts';
import { searchSystem } from './features/search.ts';
import { actionsSystem } from './features/actions.ts';
import { promptsSystem } from './features/prompts.ts';
import type { CodeSettings, CodeSystemContext } from './types.ts';

const cliLogger = createLogger('code');

/**
 * Resolves the initial base directory on system startup.
 * Priority chain: defaultBaseDirectory > baseDirectory > first workspace project > null
 */
function resolveInitialDirectory(codeSettings: CodeSettings | undefined, projects: AppSettings['projects']): string | null {
  // User's explicit default takes priority
  if (codeSettings?.defaultBaseDirectory) {
    return codeSettings.defaultBaseDirectory;
  }

  // Fall back to last directory they were in
  if (codeSettings?.baseDirectory) {
    return codeSettings.baseDirectory;
  }

  // Fall back to first project directory
  const firstProjectDir = projects[0]?.directories?.[0];
  if (firstProjectDir) {
    return firstProjectDir;
  }

  // No directory available
  return null;
}

type CodeStarts = {
  explorer: typeof explorerSystem;
  search: typeof searchSystem;
  codeActions: typeof actionsSystem;
  codePrompts: typeof promptsSystem;
};

type TestCliCallInput = {
  readonly provider: CliName;
  readonly configuredPath?: string;
};

type CodeShape = {
  data: CodeSystemContext;
  states: {
    booting: {};
    ready: {
      starts: CodeStarts;
      calls: { testCli: { readonly each: TestCliCallInput } };
    };
  };
};

type CodeEvent = IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>;

type CodeNormalizedAsks = NormalizeAsks<ContractAsks<Contract>>;
type DelegatedCodeAsks = Omit<CodeNormalizedAsks, 'GET_CODE_START'>;
type DelegatedAskName = keyof DelegatedCodeAsks & string;

const ASK_ENDS = new Set<string>(['failed', 'abandoned', 'unavailable', 'disconnected']);

/**
 * A child's answer, or its refusal made again as this system's own. `refuse` takes only the kinds its ask declares, and
 * the child answers the same declaration (`Contract`), so what it refused with is one of them.
 */
function unwrapChildOutcome<T>(
  outcome: Outcome<T, { readonly kind: string; readonly message: string; readonly [key: string]: unknown }>,
  refuse: (...args: never) => Error,
): T {
  if (outcome.ok) return outcome.value;
  const { kind, message, ...details } = outcome.failure;
  if (ASK_ENDS.has(kind)) throw new Error(message);
  const refuseAgain = refuse as (kind: string, message: string, details?: object) => Error;
  throw Object.keys(details).length > 0 ? refuseAgain(kind, message, details) : refuseAgain(kind, message);
}

type DelegatedAskHandlers = {
  [K in DelegatedAskName]: (
    args: DelegatedCodeAsks[K]['args'],
    scope: AskScope<CodeShape, 'ready', CodeEvent, PackNet, DelegatedCodeAsks[K]>,
  ) => Promise<Answered<Read<DelegatedCodeAsks[K]['answer']>, { data: () => void }>>;
};

/**
 * Statically analyzable routing table for every `code` ask delegated to a started child system,
 * preserving progress streaming, cancellation (`signal`), and typed refusal kinds/payloads.
 */
const DELEGATED_CHILD_ASKS: DelegatedAskHandlers = {
  'explorer.LIST_FILES': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.LIST_FILES', args), refuse), { data: () => {} }),
  'explorer.READ_FILE': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.READ_FILE', args), refuse), { data: () => {} }),
  'explorer.RESOLVE_PATH': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.RESOLVE_PATH', args), refuse), { data: () => {} }),
  'explorer.WRITE_FILE': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.WRITE_FILE', args), refuse), { data: () => {} }),
  'explorer.DELETE_FILE': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.DELETE_FILE', args), refuse), { data: () => {} }),
  'explorer.RENAME_FILE': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.RENAME_FILE', args), refuse), { data: () => {} }),
  'explorer.CREATE_DIRECTORY': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.CREATE_DIRECTORY', args), refuse), { data: () => {} }),
  'explorer.QUICK_OPEN_SEARCH': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.QUICK_OPEN_SEARCH', args), refuse), { data: () => {} }),
  'explorer.MOVE_FILES': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.MOVE_FILES', args), refuse), { data: () => {} }),
  'explorer.COPY_FILES': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('explorer'), 'explorer.COPY_FILES', args), refuse), { data: () => {} }),
  'search.SEARCH_FILES': async (args, { ask, child, progress, refuse }) =>
    answered(
      unwrapChildOutcome(
        await ask(child('search'), 'search.SEARCH_FILES', args, (updates) => {
          for (const u of updates) progress(u);
        }),
        refuse,
      ),
      { data: () => {} },
    ),
  'codeActions.OPEN_ACTION': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('codeActions'), 'codeActions.OPEN_ACTION', args), refuse), { data: () => {} }),
  'codeActions.SAVE_ACTION': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('codeActions'), 'codeActions.SAVE_ACTION', args), refuse), { data: () => {} }),
  'codePrompts.OPEN_PROMPT': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('codePrompts'), 'codePrompts.OPEN_PROMPT', args), refuse), { data: () => {} }),
  'codePrompts.SAVE_PROMPT': async (args, { ask, child, refuse }) =>
    answered(unwrapChildOutcome(await ask(child('codePrompts'), 'codePrompts.SAVE_PROMPT', args), refuse), { data: () => {} }),
};

export const codeSystem = state<CodeShape, CodeEvent, CodeNormalizedAsks>()({
  data: {
    baseDirectory: null,
    defaultBaseDirectory: null,
    openedDirectory: null,
  },
  initial: 'booting',
  states: {
    booting: {
      run: () => {
        const codeSettings = featureSettings.forFeature('code').get();
        const projects = services.settings.get<AppSettings>({ kind: 'app' }).projects;
        const baseDirectory = resolveInitialDirectory(codeSettings, projects);
        return {
          at: 'ready',
          data: {
            baseDirectory,
            defaultBaseDirectory: codeSettings.defaultBaseDirectory ?? null,
            openedDirectory: baseDirectory,
          },
        };
      },
    },
    ready: {
      setup: ({ data, tell }) => {
        tell('sourceControl', { type: 'FOLDER_SHOWN', directory: data.baseDirectory });
      },
      starts: (start) => ({
        explorer: start(explorerSystem, { given: (data) => ({ baseDirectory: data.baseDirectory }) }),
        search: start(searchSystem, { given: (data) => ({ baseDirectory: data.baseDirectory }) }),
        codeActions: actionsSystem,
        codePrompts: promptsSystem,
      }),
      calls: ({ each }) => ({
        testCli: each({
          whenPending: 'restart',
          args: (_key, input) => input,
          work: ({ provider, configuredPath }) => testCli(provider, configuredPath),
          done: (outcome, { input, broadcast }) => {
            if (outcome.ok) {
              if (outcome.value.success) {
                featureSettings.forFeature('code').set({ path: ['cliPaths', input.provider], value: outcome.value.resolvedPath });
              } else {
                cliLogger.error(`CLI test failed for "${input.provider}"`, { error: outcome.value.error });
              }
              broadcast('host/settings', { type: 'CLI_TEST_RESULT', provider: input.provider, ...outcome.value });
              return;
            }
            cliLogger.error(`CLI test failed for "${input.provider}"`, { error: outcome.failure.message });
            broadcast('host/settings', {
              type: 'CLI_TEST_RESULT',
              provider: input.provider,
              success: false,
              error: outcome.failure.message,
            });
          },
        }),
      }),
      on: {
        TEST_CLI_PROVIDER: ({ provider }, { call, broadcast }) => {
          if (!isCliName(provider)) {
            broadcast('host/settings', {
              type: 'CLI_TEST_RESULT',
              provider,
              success: false,
              error: `Unknown CLI provider: ${provider}`,
            });
            return;
          }
          const configuredPath = featureSettings.forFeature('code').get().cliPaths[provider];
          call('testCli', provider, { provider, configuredPath });
        },

        // The open files and git each say what, if anything, differs
        CHECK_FOR_EXTERNAL_CHANGES: (event, { tell, child }) => {
          tell(child('explorer'), { type: 'explorer.CHECK_OPEN_FILES' });
          tell('sourceControl', { type: 'CHECK', byWindow: event.by === 'window' });
        },
        OPEN_FILES_MAY_HAVE_CHANGED: (_event, { tell, child }) => {
          tell(child('explorer'), { type: 'explorer.CHECK_OPEN_FILES' });
        },

        FEATURE_SETTINGS_UPDATED: (event, { data, raise, tell }) => {
          const settings = event.settings as CodeSettings;

          // The resolved paths are cached, so a change to this feature's settings is where the cache is dropped
          clearCliPathCache();

          // The terminals' settings and source control's are this feature's
          tell('terminal', { type: 'SETTINGS_CHANGED' });
          tell('sourceControl', { type: 'SETTINGS_CHANGED' });

          // A new default moves the explorer there at once; the same default arriving again leaves the user's browsing alone
          if (
            settings.defaultBaseDirectory
            && settings.defaultBaseDirectory !== data.defaultBaseDirectory
            && settings.defaultBaseDirectory !== data.baseDirectory
          ) {
            // Apply the new default base directory; mark as non-navigation so it doesn't overwrite baseDirectory
            raise({
              type: 'SET_BASE_DIRECTORY',
              path: settings.defaultBaseDirectory,
              fromUserNavigation: false,
            });
          }

          return { data: { defaultBaseDirectory: settings.defaultBaseDirectory ?? null } };
        },

        SET_BASE_DIRECTORY: (event, { data, tell, child, broadcast }) => {
          if (event.fromUserNavigation !== false) {
            featureSettings.forFeature('code').set({ path: ['baseDirectory'], value: event.path });
          }
          if (event.path === data.baseDirectory) return;

          tell(child('explorer'), { type: 'explorer.UPDATE_BASE_DIRECTORY', path: event.path });
          tell(child('search'), { type: 'search.UPDATE_BASE_DIRECTORY', path: event.path });
          tell('sourceControl', { type: 'FOLDER_SHOWN', directory: event.path });

          // News for every window; each asks again for what it shows of the new directory
          broadcast('code', { type: 'BASE_DIRECTORY_CHANGED', baseDirectory: event.path });

          return {
            data: {
              baseDirectory: event.path,
              // A folder the user opened is what the picker lists; one the picker chose is a repository inside it
              openedDirectory: event.fromPicker ? data.openedDirectory : event.path,
            },
          };
        },

        SELECT_REPOSITORY: ({ path }, { raise }) => {
          raise({ type: 'SET_BASE_DIRECTORY', path, fromUserNavigation: true, fromPicker: true });
        },

        // Routed incoming events to child systems
        'explorer.CLOSE_FILE': (event, { tell, child }) => {
          tell(child('explorer'), event);
        },
      },
      answers: {
        GET_CODE_START: (_args, { data }) => ({
          baseDirectory: data.baseDirectory,
          openedDirectory: data.openedDirectory,
          settings: featureSettings.forFeature('code').get(),
        }),
        ...DELEGATED_CHILD_ASKS,
      },
    },
  },
});

const _contractMatches: StateMatchesContract<typeof codeSystem, Contract> = true;
void _contractMatches;

export default codeSystem;
