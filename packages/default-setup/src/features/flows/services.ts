// What scripts call as `services.flows`.
import { tell } from '#features/scripts/doors.ts';

export const flows = {
  /**
   * Says that something happened, for the flows that start on it, or for only one of them. The name is one that a pack says
   * it sends, or one of the user's own
   */
  emit(name: string, payload: object = {}, { flow }: { flow?: string } = {}): void {
    tell('flows', { type: 'FLOW_EVENT', name, payload, ...(flow !== undefined && { flow }) });
  },
};
