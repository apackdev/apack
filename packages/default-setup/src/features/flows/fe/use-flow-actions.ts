// What can be done with flows, from the list and from the editor alike. Each tells the person where it couldn't be done.
import type { Outcome } from '@apackdev/state';
import { notify } from '@apackdev/sdk/fe';
import { askToRemove } from '#features/scripts/shared/ask-to-remove.ts';
import { exportChosen, importChosen } from '#features/scripts/shared/choose-files.ts';
import { useFeature } from '#generated/fe.ts';
import { newFlow } from '../model/document.ts';
import type { FlowSummary } from '../views.ts';

export function useFlowActions() {
  const { run } = useFeature('flows');

  /** What was answered, or nothing once the person was told that it wasn't done */
  async function done<T>(title: string, asked: Promise<Outcome<T, { kind: string; message: string }>>): Promise<T | undefined> {
    const outcome = await asked;
    if (outcome.ok) return outcome.value;
    notify({ kind: 'error', title, text: outcome.failure.message });
    return undefined;
  }

  return {
    add: () => done("Couldn't create the flow", run.add({ document: newFlow() })),
    duplicate: (id: string) => done("Couldn't duplicate the flow", run.duplicate({ id })),
    rename: (id: string, label: string) => done("Couldn't rename the flow", run.rename({ id, label })),
    setEnabled: (ids: readonly string[], enabled: boolean) =>
      Promise.all(
        ids.map((id) => done(enabled ? "Couldn't turn on the flow" : "Couldn't turn off the flow", run.setEnabled({ id, enabled }))),
      ),
    importFiles: () => importChosen('flow', run.importFiles),
    exportThese: (ids: readonly string[]) => exportChosen('flow', [...ids], run.exportTo),
    /** Asks first. Answers whether they are gone, or what their packs ship again */
    async remove(flows: ReadonlyArray<Pick<FlowSummary, 'id' | 'label' | 'origin'>>): Promise<boolean> {
      if (!(await askToRemove('flow', flows))) return false;
      const removed = await run.remove({ ids: flows.map(({ id }) => id) });
      if (!removed.ok)
        notify({
          kind: 'error',
          title: `Couldn't delete or reset ${flows.length === 1 ? 'the flow' : 'the flows'}`,
          text: removed.failure.message,
        });
      return removed.ok;
    },
  };
}
