// Asks the host's own features and follows them as a window does, over the registration the app runs. No bus: what a
// window's ask becomes on its way here is the bus's specs' subject.
import { transact, boundEars } from '@apackdev/sdk/ears';
import type { UntypedAskOutcome } from '@apackdev/sdk/events';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { createCommandRunner, findCommand } from '../../src/bus/commands.ts';
import { hostPack } from '../../src/features/index.ts';
import type { PackRegistry } from '../../src/packs/registry.ts';
import { HOST } from '../../src/refs.ts';
import { createViewHost } from '../../src/views/index.ts';

type HostFeature = 'application' | 'developer' | 'help' | 'packs' | 'secrets' | 'settings';

export function runHostFeatures(registry: PackRegistry, runs?: Parameters<typeof hostPack>[0]) {
  registry.registerPack(hostPack(runs));
  const commands = createCommandRunner(registry, { transact, beginWork: () => ({ run: (code) => code(), end: () => {} }) });
  const stopCommands = commands.open();
  const views = createViewHost({ ears: boundEars, packs: registry });

  return {
    /** Asks one of a feature's commands. `heard` hears its progress; aborting `signal` is the asker leaving */
    ask(
      feature: HostFeature,
      name: string,
      args: object = {},
      { heard = () => {}, signal }: { heard?: (update: unknown) => void; signal?: AbortSignal } = {},
    ): Promise<UntypedAskOutcome> {
      const command = findCommand(registry, HOST[feature], name);
      if (!command) throw new Error(`"${HOST[feature]}" has no command "${name}"`);
      return new Promise((onDone) => {
        const leave = commands.run({ ref: HOST[feature], name, command, args, onProgress: heard, onDone });
        signal?.addEventListener('abort', leave);
      });
    },
    /** What following a view was told, in order, from now on */
    follow(feature: HostFeature, view: string, args: object = {}): { updates: ViewUpdate[]; last(): unknown; stop(): void } {
      const updates: ViewUpdate[] = [];
      const { stop } = views.watch({ ref: HOST[feature], view, args }, (update) => updates.push(update));
      return {
        updates,
        last() {
          const update = updates.at(-1);
          if (!update?.ok) throw new Error(update ? update.error : `"${view}" has shown nothing yet`);
          return update.value;
        },
        stop,
      };
    },
    [Symbol.dispose]() {
      views.close();
      stopCommands();
      registry.unregisterPack('host');
    },
  };
}
