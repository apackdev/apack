// The keys the shipped commands start with: each press does one thing, and what the window itself does is never hidden by
// what is open in it.
import { beforeAll, describe, expect, it } from 'vitest';
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { HostShellState } from '@apackdev/sdk/fe';
import { state } from '@apackdev/state';
import { population } from '@apackdev/sdk/testing';
import { asPressed } from '@apackdev/sdk/utils/pure';
import { startShell } from '@apackdev/tools/testing/harness';
import pack from '../pack.ts';

type Command = HostShellState['windowCommands'][number];

const declared = population(
  'the commands this pack ships',
  Object.entries(pack.definition.features).flatMap(([surface, { definition }]) =>
    (definition.surface?.palette ?? []).map((entry: PaletteEntry) => ({ ...entry, surface, key: `${surface}/${entry.id}` })),
  ),
);
/** The commands of the window itself, as its shell has them */
let ofWindow: readonly Command[];
beforeAll(async () => {
  // It opens a surface as it starts, whichever
  const shell = await startShell({ surfaces: { other: { state: state<{}, never>()({}) } } });
  ofWindow = population('the commands of the window', shell.read()!.data.windowCommands);
  shell.stop();
});

const keysOf = (commands: readonly Command[]) => commands.map(({ key }) => key);

// `cmd` and `ctrl` are one key off a Mac, so commands may share keys on one keyboard and not on the other
describe.each([
  ['a Mac', true],
  ['any other machine', false],
])('on %s', (_machine, isMac) => {
  const withKeys = <C extends Command>(commands: readonly C[]) => commands.filter(({ shortcut }) => shortcut !== undefined);
  const pressed = ({ shortcut }: Command) => asPressed(shortcut!, isMac);
  /** The commands that share keys, by the keys */
  const shared = (commands: readonly Command[]) =>
    Object.entries(Object.groupBy(withKeys(commands), pressed))
      .filter(([, those]) => those!.length > 1)
      .map(([keys, those]) => [keys, keysOf(those!)]);

  it('gives no keys to two commands of one surface, and none to two that work everywhere', () => {
    for (const surface of new Set(declared.map((command) => command.surface)))
      expect(shared(declared.filter((command) => command.surface === surface))).toEqual([]);
    expect(shared(declared.filter(({ everywhere }) => everywhere))).toEqual([]);
  });

  it('leaves the window’s own keys to it in every surface', () => {
    const own = withKeys(ofWindow).map(pressed);
    expect(own).toContain('cmd+k');
    expect(keysOf(withKeys(declared).filter((command) => own.includes(pressed(command))))).toEqual([]);
  });

  // Those keys close the window where nothing in it is to be closed (`closeOnItsKey`), and a command that has them always
  // would keep them from it
  it('closes something by the window’s closing keys only while there is something', () => {
    const closing = withKeys(declared).filter((command) => pressed(command) === 'cmd+w');
    expect(keysOf(closing)).toEqual(expect.arrayContaining(['browser/close-tab', 'code/close-tab', 'threads/close-tab']));
    expect(keysOf(closing.filter(({ when }) => !when))).toEqual([]);
    expect(keysOf(closing.filter(({ repeats }) => !repeats)), 'held, they close one after another in each').toEqual([]);
  });
});
