// What a window asks the app to do with the user's API keys. It follows them as `follow('host/secrets', 'stored')`,
// which is their metadata (`SecretsSnapshot`): nothing ever answers a value.
import type { SecretProvider } from '@apackdev/sdk/services';

type SecretAsk<Args extends object> = { args: Args; answer: void; refuses: 'refused' };

export type SecretsAsks = {
  /** A value goes in here and in `replaceValue`, and nowhere else. A window asks both privately, so no trace holds it */
  add: SecretAsk<{ provider: SecretProvider; label: string; value: string }>;
  replaceValue: SecretAsk<{ id: string; value: string }>;
  /** Uses this key for its provider from now on */
  select: SecretAsk<{ id: string }>;
  rename: SecretAsk<{ id: string; label: string }>;
  delete: SecretAsk<{ id: string }>;
  /** Where there is no OS credential store: keeps keys with a data key in a file, as the user chose */
  allowUnprotected: SecretAsk<{}>;
};
