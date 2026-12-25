// The window's commands as a form of Settings: each by what it does, under the surface that hears it, asking for its keys.
import { computed } from 'vue';
import { HOST, type WindowCommand } from '@apackdev/host/fe';
import { _useSurfaceData } from '@apackdev/sdk/fe';
import { shortcutKeys, type Shortcut } from '@apackdev/sdk/utils/pure';
import { foundInForm, type FormLayout, type JsonSchema } from '@apackdev/ui/components/SchemaForm';

/** What a form takes to ask for keys. A command goes by its name in the window (`WindowCommand.key`) */
export interface ShortcutForm {
  schema: JsonSchema;
  /** A part for each surface */
  layout: FormLayout;
  /** The keys that work now */
  keys: Record<string, Shortcut | null>;
  /** Those that each starts with */
  initial: Record<string, Shortcut | null>;
}

const ofEach = <T>(commands: readonly WindowCommand[], read: (command: WindowCommand) => T): Record<string, T> =>
  Object.fromEntries(commands.map((command) => [command.key, read(command)]));

const formOf = (commands: readonly WindowCommand[]): ShortcutForm => ({
  schema: {
    type: 'object',
    properties: ofEach(commands, ({ title, surface, everywhere }) => ({
      title,
      // That what the window does itself works everywhere needs no saying
      ...(everywhere && surface !== HOST.application && { description: 'Works in every view' }),
      'type': ['string', 'null'],
      'x-control': 'shortcut',
    })),
  },
  layout: [...Map.groupBy(commands, ({ surface }) => surface).values()].map((own) => ({
    title: own[0]!.label,
    fields: own.map(({ key }) => key),
  })),
  keys: ofEach(commands, ({ shortcut }) => shortcut ?? null),
  initial: ofEach(commands, ({ initial }) => initial ?? null),
});

/** The keys that a search names, whether they are written (`cmd+shift+f`) or as they are shown (`⇧⌘F`) */
const keysIn = (query: string): string[] => query.toLowerCase().match(/[a-z]+\d*|[^\s+]/g) ?? [];

function withKeys(commands: readonly WindowCommand[], query: string): WindowCommand[] {
  const keys = keysIn(query);
  if (keys.length === 0) return [];
  return commands.filter(({ shortcut }) => {
    if (!shortcut) return false;
    const names = [...shortcut.split('+'), ...shortcutKeys(shortcut)].map((name) => name.toLowerCase());
    return keys.every((key) => names.includes(key));
  });
}

/** The commands as they are now, for the page that lists them and for what searches all settings, which no component may do */
export function useShortcutForm() {
  const ofWindow = _useSurfaceData(HOST.application, (shell: { windowCommands: readonly WindowCommand[] }) => shell.windowCommands);
  const commands = computed(() => ofWindow.value ?? []);
  const all = computed(() => formOf(commands.value));

  /** Those with its words, which are for the form to look for again and to mark, or else those with its keys */
  function find(query: string): { form: ShortcutForm; words: string; names: string[] } | undefined {
    const { schema, layout } = all.value;
    const names = foundInForm(query, schema, layout);
    if (names.length > 0) return { form: all.value, words: query, names };
    const found = withKeys(commands.value, query);
    return found.length > 0 ? { form: formOf(found), words: '', names: found.map(({ title }) => title) } : undefined;
  }

  return { commands, find };
}
