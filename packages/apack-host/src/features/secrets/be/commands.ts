// Changes the user's API keys when a window asks for it.
import type { CommandScope } from '@apackdev/sdk/framework';
import { providerLabels } from '@apackdev/sdk/models';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { secretsStore } from '../../../secrets/index.ts';
import type { CommandsFor } from '../../commands.ts';
import type { SecretsAsks } from '../asks.ts';

const LABEL_LENGTH = 100;
const VALUE_LENGTH = 10_000;
const providers: ReadonlySet<string> = new Set([...Object.keys(providerLabels), 'custom']);

function assertLength(value: unknown, what: string, most: number): asserts value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > most) {
    throw new Error(`A key's ${what} is between 1 and ${most} characters`);
  }
}

/** A change the store makes, or refuses with why. The reason never repeats a value it was given */
const change = <A extends object>(make: (args: A) => void) => ({
  refuses: ['refused'] as const,
  run(args: A, { refuse }: CommandScope): void {
    try {
      make(args);
    } catch (error) {
      const message = errorMessage(error);
      const value = 'value' in args && typeof args.value === 'string' ? args.value : '';
      throw refuse('refused', value ? message.replaceAll(value, '[REDACTED]') : message);
    }
  },
});

export const secretsCommands: CommandsFor<SecretsAsks> = {
  add: change(({ provider, label, value }) => {
    if (!providers.has(provider)) throw new Error(`"${provider}" isn't a provider keys are kept for`);
    assertLength(label, 'label', LABEL_LENGTH);
    assertLength(value, 'value', VALUE_LENGTH);
    secretsStore.add(provider, label, value);
  }),
  replaceValue: change(({ id, value }) => {
    assertLength(value, 'value', VALUE_LENGTH);
    secretsStore.replaceValue(id, value);
  }),
  select: change(({ id }) => secretsStore.select(id)),
  rename: change(({ id, label }) => {
    assertLength(label, 'label', LABEL_LENGTH);
    secretsStore.rename(id, label);
  }),
  delete: change(({ id }) => secretsStore.delete(id)),
  allowUnprotected: change(() => secretsStore.allowUnprotected()),
};
