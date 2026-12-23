// The palette as the window has it: opened and closed, what becomes of a choice, and what a command does once it is chosen
// or its keys are pressed.
import type { SearchHit } from '@apackdev/sdk/define';
import { resolveName, splitRef } from '@apackdev/sdk/ids';
import { HOST } from '../../../../refs.ts';
import type { ShellHandlers, ShellScope } from '../shell-scope.ts';
import type { ChosenAction, PaletteState, ShellCatalog, ShellContext, ShellEvent } from '../types.ts';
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
  ],
} as const satisfies CommandSource;

/** The command that opens the palette, by its key. Pressed again, its shortcut closes it */
export const PALETTE_COMMAND = `${WINDOW.ref}/${WINDOW.palette[0].id}`;
/** The one that goes to what needs the person next */
export const NEXT_ATTENTION_COMMAND = `${WINDOW.ref}/${WINDOW.palette[1].id}`;

/** What the packs that run offer the window, beside what it does itself */
export function offered(catalog: ShellCatalog): Pick<ShellContext, 'windowCommands' | 'searchSources'> {
  const offers = catalog.offers();
  return {
    windowCommands: commandsOf([WINDOW, ...offers], {}),
    searchSources: offers.filter(({ isSearched }) => isSearched).map(({ ref, label }) => ({ ref, label })),
  };
}

export const CLOSED: PaletteState = { isOpen: false, commands: [] };

/** Opens it, which a window does once it is connected and its person has been shown around (`machine.ts`) */
export const openPalette = ({ runtime }: ShellScope) =>
  (({ within, inPage }, { data }) => {
    const commands = applying(data.windowCommands, runtime.surfaceData).filter(({ key }) => key !== PALETTE_COMMAND);
    return { data: { palette: { isOpen: true, commands, within, inPage } } };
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

export const paletteHandlers = ({ pageKeys }: ShellScope) =>
  ({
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
