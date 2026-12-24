// The palette as the window has it: opened and closed, what becomes of a choice, and what a command does once it is chosen
// or its keys are pressed.
import type { SearchHit } from '@apackdev/sdk/define';
import type { AppSettingsPage } from '@apackdev/sdk/fe';
import { resolveName, splitRef } from '@apackdev/sdk/ids';
import type { AppSettings } from '@apackdev/sdk/types';
import { HOST } from '../../../../refs.ts';
import type { ShellHandlers, ShellScope } from '../shell-scope.ts';
import type { ChosenAction, PaletteState, ShellContext, ShellEvent, ShellOptions } from '../types.ts';
import { applying, commandsOf, type CommandSource } from './commands.ts';
import type { PaletteChoice } from './groups.ts';

/** What the window does itself */
const WINDOW = {
  ref: HOST.application,
  label: 'Window',
  palette: [
    {
      id: 'palette',
      title: 'Search everything',
      shortcut: 'cmd+k',
      everywhere: true,
      event: { type: 'OPEN_PALETTE' } satisfies ShellEvent,
    },
    {
      id: 'next-attention',
      title: 'Go to what needs you next',
      shortcut: 'cmd+shift+u',
      everywhere: true,
      when: 'attention' satisfies keyof ShellContext,
      event: { type: 'OPEN_NEXT_ATTENTION' } satisfies ShellEvent,
    },
    {
      id: 'previous-surface',
      title: 'Previous surface',
      shortcut: 'cmd+alt+up',
      everywhere: true,
      repeats: true,
      event: { type: 'SWITCH_SURFACE_UP' } satisfies ShellEvent,
    },
    {
      id: 'next-surface',
      title: 'Next surface',
      shortcut: 'cmd+alt+down',
      everywhere: true,
      repeats: true,
      event: { type: 'SWITCH_SURFACE_DOWN' } satisfies ShellEvent,
    },
    {
      id: 'side-panel',
      title: 'Show or hide the side panel',
      shortcut: 'cmd+b',
      everywhere: true,
      event: { type: 'TOGGLE_INSPECTION_PANEL' } satisfies ShellEvent,
    },
    {
      id: 'shortcuts',
      title: 'Change keyboard shortcuts',
      everywhere: true,
      event: {
        type: 'OPEN_SURFACE',
        surface: HOST.settings,
        events: [{ type: 'PAGE.OPEN', page: 'shortcuts' satisfies AppSettingsPage }],
      } satisfies ShellEvent,
    },
  ],
} as const satisfies CommandSource;

const named = (id: (typeof WINDOW)['palette'][number]['id']): string => `${WINDOW.ref}/${id}`;
/** The command that opens the palette, by its key. Pressed again, its shortcut closes it */
export const PALETTE_COMMAND = named('palette');
/** The one that goes to what needs the person next */
export const NEXT_ATTENTION_COMMAND = named('next-attention');
export const SIDE_PANEL_COMMAND = named('side-panel');

/** What the packs that run offer the window, beside what it does itself, with the keys the person gave each command */
export function offered({
  catalog,
  settings,
}: Pick<ShellOptions, 'catalog' | 'settings'>): Pick<ShellContext, 'windowCommands' | 'searchSources'> {
  const offers = catalog.offers();
  return {
    windowCommands: commandsOf([WINDOW, ...offers], settings.port.get<AppSettings>({ kind: 'app' })?.shortcuts ?? {}),
    searchSources: offers.filter(({ isSearched }) => isSearched).map(({ ref, label }) => ({ ref, label })),
  };
}

export const CLOSED: PaletteState = { isOpen: false, commands: [] };

/** Opens it, which a window does once it is connected and its person has been shown around (`machine.ts`) */
export const openPalette = ({ runtime }: ShellScope) =>
  (({ within, inPage }, { data }) => {
    const commands = applying(data.windowCommands, runtime.surfaceData).filter(({ key }) => key !== PALETTE_COMMAND);
    const source = data.searchSources.find(({ ref }) => ref === within);
    return { data: { palette: { isOpen: true, commands, within: source, inPage } } };
  }) satisfies ShellHandlers['OPEN_PALETTE'];

/** Opens what a feature found, or what needs the person in it. It names a surface as its pack does */
export const opening = (feature: string, { surface = feature, open }: Pick<SearchHit, 'surface' | 'open'>): ChosenAction => ({
  type: 'OPEN_SURFACE',
  surface: resolveName(surface, splitRef(feature)!.packId),
  events: [open],
});

function actionOf(choice: PaletteChoice): ChosenAction {
  switch (choice.kind) {
    case 'command':
      return { type: 'RUN_COMMAND', command: choice.command.key, isChosen: true };
    case 'surface':
      return { type: 'OPEN_SURFACE', surface: choice.surface, events: [] };
    case 'hit':
      return opening(choice.source.ref, choice.hit);
    case 'attention':
      return { type: 'OPEN_ATTENTION', key: choice.item.key };
  }
}

export const paletteHandlers = ({ catalog, settings, pageKeys }: ShellScope) =>
  ({
    SHORTCUTS_CHANGED: () => ({ data: offered({ catalog, settings }) }),
    PAUSE_SHORTCUTS: () => ({ data: { shortcutsPaused: true } }),
    RESUME_SHORTCUTS: () => ({ data: { shortcutsPaused: false } }),

    CLOSE_PALETTE: (_event, { data }) => ({ data: { palette: { ...data.palette, isOpen: false } } }),

    CHOOSE: ({ choice }, { data, call }) => {
      if (choice.kind === 'command') call('countUse', { key: choice.command.key });
      else if (choice.kind === 'surface') call('countUse', { key: choice.surface });
      return { data: { palette: { ...data.palette, isOpen: false, chosen: actionOf(choice) } } };
    },

    PALETTE_CLOSED: (_event, { data, raise }) => {
      const { isOpen, inPage, chosen } = data.palette;
      if (isOpen) return;
      if (inPage) pageKeys?.giveBack();
      if (chosen) raise(chosen);
      return { data: { palette: CLOSED } };
    },

    RUN_COMMAND: ({ command: named, isChosen, inPage }, { data, raise }) => {
      const command = data.windowCommands.find(({ key }) => key === named);
      if (!command) return;
      const { key, surface, everywhere, event } = command;
      if (data.palette.isOpen) {
        // It lists them with their keys, so pressing those chooses one. Its own close it
        const chosen = key === PALETTE_COMMAND ? undefined : ({ type: 'RUN_COMMAND', command: key } as const);
        return { data: { palette: { ...data.palette, isOpen: false, chosen } } };
      }
      // Each event of the window's own is one of the shell's (`WINDOW`)
      if (surface === HOST.application) raise({ ...event, inPage } as ShellEvent);
      else if (isChosen && !everywhere) raise({ type: 'OPEN_SURFACE', surface, events: [event] });
      else raise({ type: 'SEND_TO_SURFACE', surface, events: [event] });
    },

    RELEASE_COMMAND: ({ command: named }, { data, raise }) => {
      const command = data.windowCommands.find(({ key }) => key === named);
      if (command?.released) raise({ type: 'SEND_TO_SURFACE', surface: command.surface, events: [command.released] });
    },
  }) satisfies ShellHandlers;
