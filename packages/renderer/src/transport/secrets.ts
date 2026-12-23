import { HOST, type SecretsAsks } from '@apackdev/host/fe';
import { _askOver } from '@apackdev/sdk/events';
import { windowTransport } from '@/transport';

/** Asks for a change to the user's API keys, throwing why when it is refused. The keys as they are then are followed */
export async function changeSecrets<K extends keyof SecretsAsks>(name: K, args: SecretsAsks[K]['args']): Promise<void> {
  // Private: its arguments hold a key's value
  const outcome = await _askOver(windowTransport, HOST.secrets, name, args, {}, { private: true });
  if (!outcome.ok) throw new Error(outcome.failure.message);
}
