// What scripts call as `services.flows`.
import { afterCommit } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import { currentRun } from './run/runner.ts';

export const flows = {
  /**
   * Says that something happened, for the flows that start on it, or for only one of them, once the write it is said in is
   * committed. The name is one that a pack says it sends, or one of the user's own
   */
  emit(name: string, payload: object = {}, { flow }: { flow?: string } = {}): void {
    afterCommit(() => tell('flows', { type: 'FLOW_EVENT', name, payload, ...(flow !== undefined && { flow }) }));
  },
  /** Tells the person something: it is in the app's list of what needs them until they have looked at the run that said it */
  notify(title: string, text = ''): void {
    const run = currentRun();
    tell('flows', { type: 'NOTICE', title, text, ...(run !== undefined && { run }) });
  },
};
