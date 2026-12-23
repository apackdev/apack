import { hasDesignation } from '@apackdev/sdk/designations';
import { untypedTell } from '@apackdev/sdk/events';

/** Stops the flows that run and starts the brain over on the data as it is now, where a pack plays the brain */
export function restartBrain(): void {
  if (hasDesignation('brain')) untypedTell({ role: 'brain' }, { type: 'RESTART_BRAIN' });
}
