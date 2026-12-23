import type { Value } from '@apackdev/state';
import type { SurfaceChrome, TrailClickEvent } from '@apackdev/sdk/fe';
import type { PackContentPreview } from '@apackdev/sdk/framework';
import { splitRef, type FeatureRef } from '@apackdev/sdk/ids';
import { createLogger } from '@apackdev/sdk/logger';
import type { SecretMetadata, SecretsStatus } from '@apackdev/sdk/services';
import { hostState } from '../../../state.ts';
import type { PacksAsks } from '../../packs/asks.ts';
import { createHelpContext, reduceHelp, type HelpContext, type HelpEvent } from './help.ts';

export const id = 'settings' as const;

const logger = createLogger('host/settings');

export type ImportMode = 'keep-existing' | 'replace-on-collision' | 'wipe-and-replace';

export interface PackContentImport {
  status: 'idle' | 'previewing' | 'selecting' | 'importing' | 'success' | 'error';
  directory: string | null;
  preview: PackContentPreview | null;
  /** Per content key (as the preview lists them): the item keys currently ticked. */
  selection: Record<string, string[]>;
  /** Which content key rows are currently expanded in the UI. */
  expanded: Record<string, boolean>;
  importMode: ImportMode;
  restartBrain: boolean;
  result: Record<string, { created: number; updated: number; skipped: number }> | null;
  /** Records the import couldn't write, when it finished */
  errors: string[];
  error: string | null;
}

function freshContentImport(): PackContentImport {
  return {
    status: 'idle',
    directory: null,
    preview: null,
    selection: {},
    expanded: {},
    importMode: 'replace-on-collision',
    restartBrain: false,
    result: null,
    errors: [],
    error: null,
  };
}

export interface SettingsContext {
  /** The stored API keys, without values */
  secrets: SecretMetadata[];
  secretsStatus: SecretsStatus | null;
  cliTestResults: Record<string, { status: 'idle' | 'testing' | 'success' | 'error'; resolvedPath?: string; error?: string }>;
  packContentImport: PackContentImport;
  activeTab: 'general' | 'packs' | 'features' | 'help';
  help: HelpContext;
  generalNavItem: 'personal' | 'secrets' | 'projects' | 'application' | 'json';
  selectedFeatureId: string | null;
  /** Whether the app is being reset, which is answered once its data, settings and keys are gone */
  resetting: boolean;
}

type UIEvent =
  | { type: 'TAB.SELECT'; tab: 'general' | 'packs' | 'features' | 'help' }
  | { type: 'GENERAL_NAV.SELECT'; item: 'personal' | 'secrets' | 'projects' | 'application' | 'json' }
  // A surface by its ref: other packs send it too, so a bare name would be read as this pack's
  | { type: 'FEATURE.SELECT'; featureId: FeatureRef }
  | { type: 'CLI.TEST'; provider: string }
  | { type: 'PACK_CONTENT.PREVIEW'; directory: string }
  | { type: 'PACK_CONTENT.TOGGLE_EXPAND'; key: string }
  | { type: 'PACK_CONTENT.TOGGLE_TYPE_ALL'; key: string }
  | { type: 'PACK_CONTENT.TOGGLE_ITEM'; key: string; item: string }
  | { type: 'PACK_CONTENT.SET_MODE'; mode: 'keep-existing' | 'replace-on-collision' | 'wipe-and-replace' }
  | { type: 'PACK_CONTENT.TOGGLE_RESTART_BRAIN' }
  | { type: 'PACK_CONTENT.CONFIRM_IMPORT' }
  | { type: 'PACK_CONTENT.CANCEL' }
  | { type: 'PACK_CONTENT.RESET_STATUS' }
  | { type: 'APP.RESET' };

export type SettingsEvents =
  | UIEvent
  | TrailClickEvent
  | HelpEvent
  | { type: 'CLI_TEST_RESULT'; provider: string; success: boolean; error?: string; resolvedPath?: string };

/** What only a window can do */
export interface SettingsIO {
  /** Start the app over, once a reset has finished */
  restart(): void;
  /** Tell the user something went wrong */
  report(message: string): void;
}

type SettingsShape = {
  data: SettingsContext;
  calls: {
    previewContent: { readonly single: PacksAsks['previewContent']['args'] };
    importContent: { readonly single: PacksAsks['importContent']['args'] };
    resetApp: 'single';
  };
};

export const settingsChrome: SurfaceChrome<Value<SettingsShape>> = {
  default: { label: 'Settings', target: 'idle' },
};

/** The Settings surface's state. The renderer passes the window's `io`; a test passes fakes. */
export function createSettingsMachine(io: SettingsIO) {
  return hostState<SettingsShape, SettingsEvents>()({
    data: {
      secrets: [],
      secretsStatus: null,
      cliTestResults: {},
      packContentImport: freshContentImport(),
      activeTab: 'general',
      help: createHelpContext(),
      generalNavItem: 'application',
      selectedFeatureId: null,
      resetting: false,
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
    calls: ({ single }) => ({
      previewContent: single('packs', 'previewContent', {
        // Another directory chosen before the first was read
        whenPending: 'restart',
        done: (outcome, { data }) => ({
          data: {
            packContentImport: outcome.ok
              ? {
                  ...data.packContentImport,
                  status: 'selecting' as const,
                  preview: outcome.value,
                  selection: Object.fromEntries(
                    Object.entries(outcome.value.content).map(([key, items]) => [key, items.map((item) => item.key)]),
                  ),
                }
              : { ...data.packContentImport, status: 'error' as const, error: outcome.failure.message },
          },
        }),
      }),
      importContent: single('packs', 'importContent', {
        done: (outcome, { data }) => ({
          data: {
            packContentImport: outcome.ok
              ? { ...data.packContentImport, status: 'success' as const, result: outcome.value.result, errors: outcome.value.errors }
              : { ...data.packContentImport, status: 'error' as const, error: outcome.failure.message },
          },
        }),
      }),
      resetApp: single('settings', 'resetApp', {
        done: (outcome) => {
          if (outcome.ok) return io.restart();
          io.report(`Reset failed: ${outcome.failure.message}`);
          return { data: { resetting: false } };
        },
      }),
    }),
    on: {
      TRAIL_CLICK: () => {},
      'HELP.OPEN': (event, { data }) => ({ data: { help: reduceHelp(data.help, event), activeTab: 'help' } }),
      'HELP.READ': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
      'HELP.BACK': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
      'HELP.SEARCH': (event, { data }) => ({ data: { help: reduceHelp(data.help, event) } }),
      'TAB.SELECT': (event) => ({ data: { activeTab: event.tab } }),
      'GENERAL_NAV.SELECT': (event) => ({ data: { generalNavItem: event.item } }),
      'FEATURE.SELECT': (event, { data }) => {
        // Another pack may send it, so a bad one is reported and ignored rather than stopping the settings surface
        if (!splitRef(event.featureId)) {
          console.error(`FEATURE.SELECT names "${event.featureId}", which isn't a feature's ref, "<packId>/<featureId>"`);
          return { data: { selectedFeatureId: data.selectedFeatureId } };
        }
        return { data: { selectedFeatureId: event.featureId } };
      },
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
      'PACK_CONTENT.PREVIEW': (event, { data, call }) => {
        call('previewContent', { directory: event.directory });
        const { importMode, restartBrain } = data.packContentImport;
        return {
          data: {
            packContentImport: {
              ...freshContentImport(),
              importMode,
              restartBrain,
              status: 'previewing' as const,
              directory: event.directory,
            },
          },
        };
      },
      'PACK_CONTENT.TOGGLE_EXPAND': (event, { data }) => ({
        data: {
          packContentImport: {
            ...data.packContentImport,
            expanded: {
              ...data.packContentImport.expanded,
              [event.key]: !data.packContentImport.expanded[event.key],
            },
          },
        },
      }),
      'PACK_CONTENT.TOGGLE_TYPE_ALL': (event, { data }) => {
        const preview = data.packContentImport.preview;
        if (!preview) return;
        const currentlySelected = data.packContentImport.selection[event.key] ?? [];
        const allKeys = (preview.content[event.key] ?? []).map((i) => i.key);
        const nextSelection = currentlySelected.length === allKeys.length ? [] : allKeys;
        return {
          data: {
            packContentImport: {
              ...data.packContentImport,
              selection: {
                ...data.packContentImport.selection,
                [event.key]: nextSelection,
              },
            },
          },
        };
      },
      'PACK_CONTENT.TOGGLE_ITEM': (event, { data }) => {
        const current = data.packContentImport.selection[event.key] ?? [];
        const next = current.includes(event.item) ? current.filter((k) => k !== event.item) : [...current, event.item];
        return {
          data: {
            packContentImport: {
              ...data.packContentImport,
              selection: {
                ...data.packContentImport.selection,
                [event.key]: next,
              },
            },
          },
        };
      },
      'PACK_CONTENT.SET_MODE': (event, { data }) => ({
        data: {
          packContentImport: {
            ...data.packContentImport,
            importMode: event.mode,
          },
        },
      }),
      'PACK_CONTENT.TOGGLE_RESTART_BRAIN': (_event, { data }) => ({
        data: {
          packContentImport: {
            ...data.packContentImport,
            restartBrain: !data.packContentImport.restartBrain,
          },
        },
      }),
      'PACK_CONTENT.CONFIRM_IMPORT': (_event, { data, call }) => {
        const { directory, preview, selection, importMode, restartBrain } = data.packContentImport;
        if (!directory || !preview) return;

        // null = import all items of this key, [] = skip, string[] = filter.
        // An empty key should be skipped — not treated as "import everything".
        const toIncludeField = (key: string): string[] | null => {
          const selected = selection[key] ?? [];
          const total = preview.content[key].length;
          if (total === 0) return [];
          return selected.length === total ? null : [...selected];
        };

        call('importContent', {
          directory,
          include: Object.fromEntries(Object.keys(preview.content).map((key) => [key, toIncludeField(key)])),
          mode: importMode,
          restartBrain,
        });

        return {
          data: {
            packContentImport: {
              ...data.packContentImport,
              status: 'importing' as const,
              result: null,
              errors: [],
              error: null,
            },
          },
        };
      },
      'PACK_CONTENT.CANCEL': (_event, { cancel }) => {
        cancel('previewContent');
        return { data: { packContentImport: freshContentImport() } };
      },
      'PACK_CONTENT.RESET_STATUS': () => ({
        data: { packContentImport: freshContentImport() },
      }),
      'APP.RESET': (_event, { call }) => {
        call('resetApp');
        return { data: { resetting: true } };
      },
    },
  });
}

export type SettingsState = ReturnType<typeof createSettingsMachine>;
