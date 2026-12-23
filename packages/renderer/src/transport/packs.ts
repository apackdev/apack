import { HOST, type PacksAsks } from '@apackdev/host/fe';
import { _askOver } from '@apackdev/sdk/events';
import { windowTransport } from '@/transport';

/** What the app's packs answer, throwing why when they refuse */
export async function askPacks<K extends keyof PacksAsks>(name: K, args: PacksAsks[K]['args']): Promise<PacksAsks[K]['answer']> {
  const outcome = await _askOver(windowTransport, HOST.packs, name, args);
  if (!outcome.ok) throw new Error(outcome.failure.message);
  return outcome.value as PacksAsks[K]['answer'];
}
