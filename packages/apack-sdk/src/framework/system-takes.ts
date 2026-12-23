// What a machine takes from others, read off the machine itself.
import type { AnyState } from '@apackdev/state';
import { SYSTEM_EVENT_TYPES } from './define-system.ts';

/** The part of a machine's definition that says what it takes. Every state in it has the same keys */
interface TakingState {
  readonly on?: object;
  readonly answers?: object;
  readonly states?: Readonly<Record<string, TakingState>>;
}

/** The asks a system answers in any of its states */
export const systemAnswers = (machine: AnyState): string[] => named(machine, ({ answers }) => answers);

/** The events and asks a system takes from others in any of its states, and those the app sends every system */
export const systemTakes = (machine: AnyState): string[] => [
  ...new Set([...SYSTEM_EVENT_TYPES, ...named(machine, ({ on }) => on), ...systemAnswers(machine)]),
];

function named(machine: AnyState, part: (state: TakingState) => object | undefined): string[] {
  const names = new Set<string>();
  const read = (state: TakingState): void => {
    for (const name of Object.keys(part(state) ?? {})) names.add(name);
    for (const child of Object.values(state.states ?? {})) read(child);
  };
  read(machine.def as TakingState);
  return [...names];
}
