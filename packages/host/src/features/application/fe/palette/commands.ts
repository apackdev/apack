// The window's commands: what every surface offers the palette, with the keys the person gave each. The key handler, the
// palette, the page of shortcuts and whatever shows a shortcut all read this one list.
import type { PaletteEntry } from '@apackdev/sdk/define';
import { asPressed, parseShortcut, type Shortcut } from '@apackdev/sdk/utils/pure';

/** A surface and what it offers, as its pack declares them */
export interface CommandSource {
  readonly ref: string;
  /** The surface's name, which its commands are listed under */
  readonly label: string;
  readonly palette?: readonly PaletteEntry[];
}

export interface WindowCommand extends PaletteEntry {
  /** Its name in the whole window, `<pack>/<feature>/<entry>`: what a change to its keys, and its use, are kept under */
  readonly key: string;
  /** The surface that hears it */
  readonly surface: string;
  readonly label: string;
  /** The keys it has until the person changes them. `shortcut` is the ones that work */
  readonly initial?: Shortcut;
}

/** The keys the person gave commands in place of the ones they start with, by each command's `key`. `null` is none at all */
export type ShortcutChanges = Readonly<Record<string, string | null>>;

export function commandsOf(sources: readonly CommandSource[], changes: ShortcutChanges): WindowCommand[] {
  return sources.flatMap(({ ref, label, palette = [] }) =>
    palette.map(({ shortcut: initial, ...entry }): WindowCommand => {
      const key = `${ref}/${entry.id}`;
      const changed = changes[key];
      // A stored text that is no shortcut changes nothing
      const shortcut = changed === null ? undefined : (changed && parseShortcut(changed)) || initial;
      return { ...entry, key, surface: ref, label, ...(initial && { initial }), ...(shortcut && { shortcut }) };
    }),
  );
}

/** Whether a command starts with these keys, or with none (`null`): they are no change then, and aren't kept as one */
export const isInitialShortcut = ({ initial }: WindowCommand, shortcut: Shortcut | null): boolean =>
  shortcut && initial ? asPressed(shortcut) === asPressed(initial) : !shortcut && !initial;

/** What a surface holds now, by field; nothing of one that isn't running */
export type SurfaceData = (surface: string) => Readonly<Record<string, unknown>> | undefined;

/** Whether there is something in a field, which may be one inside another: `tabs.active` */
function isHeld(data: ReturnType<SurfaceData>, field: string): boolean {
  let value: unknown = data;
  for (const name of field.split('.')) value = (value as Readonly<Record<string, unknown>> | null | undefined)?.[name];
  return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

/** The commands that apply now, by what their surfaces hold (`when`) */
export const applying = (commands: readonly WindowCommand[], dataOf: SurfaceData): WindowCommand[] =>
  commands.filter(({ when, surface }) => when === undefined || isHeld(dataOf(surface), when));

/** Where a key was pressed: the surface whose part of the window has the focus, and the one that is open */
export interface PressedAt {
  readonly focused?: string;
  readonly open: string;
}

const hasKeys = ({ shortcut }: WindowCommand, pressed: Shortcut): boolean =>
  shortcut !== undefined && asPressed(shortcut) === asPressed(pressed);

/** The command a key press runs: one of the surface that has the focus, then of the one that is open, then one that works everywhere */
export function commandPressed(commands: readonly WindowCommand[], pressed: Shortcut, at: PressedAt): WindowCommand | undefined {
  const named = commands.filter((command) => hasKeys(command, pressed));
  return (
    named.find(({ surface }) => surface === at.focused)
    ?? named.find(({ surface }) => surface === at.open)
    ?? named.find(({ everywhere }) => everywhere)
  );
}

/** What else a command's keys would run in the same place, where only the first in the list does. Mostly nothing */
export function conflictsOf(commands: readonly WindowCommand[], command: WindowCommand): WindowCommand[] {
  const { shortcut } = command;
  if (!shortcut) return [];
  return commands.filter(
    (other) =>
      other.key !== command.key
      && hasKeys(other, shortcut)
      && (other.surface === command.surface || Boolean(other.everywhere && command.everywhere)),
  );
}
