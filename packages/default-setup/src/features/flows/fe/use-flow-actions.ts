// What can be done with flows, from the list and from the editor alike. Each tells the person where it couldn't be done.
import type { Outcome } from '@apackdev/state';
import { notify } from '@apackdev/sdk/fe';
import { askToRemove } from '#features/scripts/shared/ask-to-remove.ts';
import { exportChosen, importChosen } from '#features/scripts/shared/choose-files.ts';
import { useFeature } from '#features/scripts/window.ts';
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
    add: () => done('It could not be made', run.add({ document: newFlow() })),
    duplicate: (id: string) => done('It could not be copied', run.duplicate({ id })),
    rename: (id: string, label: string) => done('It could not be renamed', run.rename({ id, label })),
    setEnabled: (ids: readonly string[], enabled: boolean) =>
      Promise.all(
        ids.map((id) => done(enabled ? 'It could not be turned on' : 'It could not be turned off', run.setEnabled({ id, enabled }))),
      ),
    importFiles: () => importChosen('flow', run.importFiles),
    exportThese: (ids: readonly string[]) => exportChosen('flow', [...ids], run.exportTo),
    /** Asks first. Answers whether they are gone, or what their packs ship again */
    async remove(flows: ReadonlyArray<Pick<FlowSummary, 'id' | 'label' | 'origin'>>): Promise<boolean> {
      if (!(await askToRemove('flow', flows))) return false;
      const removed = await run.remove({ ids: flows.map(({ id }) => id) });
      if (!removed.ok) notify({ kind: 'error', title: 'They are still there', text: removed.failure.message });
      return removed.ok;
    },
  };
}
