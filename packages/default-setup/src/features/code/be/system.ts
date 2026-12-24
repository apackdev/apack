// Which folder the Code surface is over, the same one in every window: the folder the user went to last, or the one the
// settings name for it. What is asked about its files is a command (`commands.ts`), which names each by its whole path.
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import type { AppSettings } from '@apackdev/sdk';
import { services } from '@apackdev/sdk/services';
import { settingsOf } from '#generated/settings.ts';
import { state } from '#generated/state.ts';
import type { Contract } from './contract.ts';
import { checkOpenFiles } from './open-files.ts';
import type { CodeSettings } from './types.ts';
import type { SystemOf } from '@apackdev/sdk/define';

const settingsOfCode = () => settingsOf('code');

/** Where the surface starts: the folder the settings name for it, else the last one it was over, else the first project's */
function firstFolder({ defaultBaseDirectory, baseDirectory }: CodeSettings): string | null {
  const { projects } = services.settings.get<AppSettings>({ kind: 'app' });
  return defaultBaseDirectory || baseDirectory || projects[0]?.directories?.[0] || null;
}

/** Keeps which folder is open: the one it starts over next time, and where new threads work (`workingFolder`) */
function remember(folder: string): void {
  if (settingsOfCode().get().baseDirectory !== folder) settingsOfCode().set({ path: ['baseDirectory'], value: folder });
}

type CodeShape = {
  data: {
    baseDirectory: string | null;
    /**
     * The default directory the settings named when this system last heard them. The settings arrive whenever any of
     * the code settings change, the browsed `baseDirectory` included, so only a new default moves the explorer.
     */
    defaultBaseDirectory: string | null;
    /**
     * The folder the user opened, which the repository picker lists the repositories under: the base directory, until
     * the picker moves it into one of them
     */
    openedDirectory: string | null;
  };
  states: {
    booting: {};
    ready: {};
  };
};

type CodeEvent = IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>;

export const codeSystem: SystemOf<Contract, CodeShape> = state<CodeShape, CodeEvent, NormalizeAsks<ContractAsks<Contract>>>()({
  data: {
    baseDirectory: null,
    defaultBaseDirectory: null,
    openedDirectory: null,
  },
  initial: 'booting',
  states: {
    booting: {
      run: () => {
        const settings = settingsOfCode().get();
        const baseDirectory = firstFolder(settings);
        const { defaultBaseDirectory = null } = settings;
        // Nobody chose to work in the first project's: a new thread still asks for a folder there
        if (defaultBaseDirectory) remember(defaultBaseDirectory);
        return { at: 'ready', data: { baseDirectory, defaultBaseDirectory, openedDirectory: baseDirectory } };
      },
    },
    ready: {
      setup: ({ data, tell }) => {
        tell('sourceControl', { type: 'FOLDER_SHOWN', directory: data.baseDirectory });
      },
      on: {
        // The open files and git each say what, if anything, differs
        CHECK_FOR_EXTERNAL_CHANGES: ({ by }, { tell }) => {
          checkOpenFiles();
          tell('sourceControl', { type: 'CHECK', byWindow: by === 'window' });
        },

        FEATURE_SETTINGS_UPDATED: (event, { data, raise, tell }) => {
          // The terminals' settings are this feature's
          tell('terminal', { type: 'SETTINGS_CHANGED' });

          const { defaultBaseDirectory = null } = event.settings as CodeSettings;
          // A new default moves the explorer there at once; the same one arriving again leaves the user where they are
          if (defaultBaseDirectory && defaultBaseDirectory !== data.defaultBaseDirectory) {
            raise({ type: 'SET_BASE_DIRECTORY', path: defaultBaseDirectory });
          }
          return { data: { defaultBaseDirectory } };
        },

        SET_BASE_DIRECTORY: ({ path, fromPicker }, { data, tell, broadcast }) => {
          remember(path);
          if (path === data.baseDirectory) return;

          tell('sourceControl', { type: 'FOLDER_SHOWN', directory: path });
          // News for every window; each asks again for what it shows of the new directory
          broadcast('code', { type: 'BASE_DIRECTORY_CHANGED', baseDirectory: path });
          // A folder the user opened is what the picker lists; one the picker chose is a repository inside it
          return { data: { baseDirectory: path, openedDirectory: fromPicker ? data.openedDirectory : path } };
        },
        SELECT_REPOSITORY: ({ path }, { raise }) => {
          raise({ type: 'SET_BASE_DIRECTORY', path, fromPicker: true });
        },
      },
      answers: {
        GET_CODE_START: (_args, { data: { baseDirectory, openedDirectory } }) => ({
          baseDirectory,
          openedDirectory,
          settings: settingsOfCode().get(),
        }),
      },
    },
  },
});

export default codeSystem;
