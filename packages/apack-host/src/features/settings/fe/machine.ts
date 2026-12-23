import type { Value } from '@apackdev/state';
import type { SurfaceChrome, TrailClickEvent } from '@apackdev/sdk/fe';
import { createLogger } from '@apackdev/sdk/logger';
import type { SecretMetadata, SecretsStatus } from '@apackdev/sdk/services';
import { hostState } from '../../../state.ts';
import { createHelpContext, reduceHelp, type HelpContext, type HelpEvent } from './help.ts';

export const id = 'settings' as const;

const logger = createLogger('host/settings');

export interface SettingsContext {
  /** The stored API keys, without values */
  secrets: SecretMetadata[];
  secretsStatus: SecretsStatus | null;
  cliTestResults: Record<string, { status: 'idle' | 'testing' | 'success' | 'error'; resolvedPath?: string; error?: string }>;
  /** The page that is open: one of the app's own by its name, or the path of whose settings it shows (`openSettings`) */
  page: string;
  /** What is searched for in all of the settings, whose results are shown in place of the page */
  query: string;
  help: HelpContext;
}

export type SettingsEvents =
  | { type: 'PAGE.OPEN'; page: string }
  | { type: 'SEARCH'; query: string }
  | { type: 'CLI.TEST'; provider: string }
  | TrailClickEvent
  | HelpEvent
  | { type: 'CLI_TEST_RESULT'; provider: string; success: boolean; error?: string; resolvedPath?: string };

type SettingsShape = { data: SettingsContext };

export const settingsChrome: SurfaceChrome<Value<SettingsShape>> = {
  default: { label: 'Settings', target: 'idle' },
};

/** The Settings surface's state */
const settingsState = hostState<SettingsShape, SettingsEvents>()({
  data: {
    secrets: [],
    secretsStatus: null,
    cliTestResults: {},
    page: 'application',
    query: '',
    help: createHelpContext(),
  },
  follows: (follow) => ({
    secrets: follow('secrets', 'stored', {
      updated: (update) => {
        if (update.ok) return { data: { secrets: update.value.secrets, secretsStatus: update.value.status } };
        logger.error(`The API keys can't be shown: ${update.failure.message}`);
      },
    }),
    help: follow('help', 'catalog', {
      updated: (update, { data }) => {
        if (update.ok) return { data: { help: { ...data.help, catalog: update.value, loading: false } } };
        logger.error(`Help can't be shown: ${update.failure.message}`);
      },
    }),
  }),
  on: {
    TRAIL_CLICK: () => {},
    'HELP.OPEN': (event, { data }) => ({ data: { help: reduceHelp(data.help, event), page: 'help', query: '' } }),
    'HELP.READ': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
    'HELP.BACK': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
    'HELP.SEARCH': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
    'PAGE.OPEN': (event) => ({ data: { page: event.page, query: '' } }),
    'SEARCH': (event) => ({ data: { query: event.query } }),
    'CLI.TEST': (event, { data, tell }) => {
      // The code feature resolves CLIs: `resolve-cli` and the stored paths are its own
      tell(
        { peer: 'role:code' },
        {
          type: 'TEST_CLI_PROVIDER',
          provider: event.provider,
        },
      );
      return {
        data: {
          cliTestResults: { ...data.cliTestResults, [event.provider]: { status: 'testing' as const } },
        },
      };
    },
    CLI_TEST_RESULT: (event, { data }) => ({
      data: {
        cliTestResults: {
          ...data.cliTestResults,
          [event.provider]: {
            status: event.success ? ('success' as const) : ('error' as const),
            resolvedPath: event.resolvedPath,
            error: event.error,
          },
        },
      },
    }),
  },
});

export type SettingsState = typeof settingsState;
export default settingsState;
