// The events the app's own features take and send, as data: importing this constructs no system or service. What they
// are asked (`<feature>/asks.ts`) and what is followed of them (`registration.ts`) are no events.
import { eventTypes, HOST_SURFACE_EVENT_TYPES } from '@apackdev/sdk/events';
import type { PackEventContracts } from '@apackdev/sdk/framework';

export type ApplicationClientEvent =
  | { type: 'SET_SURFACE_VISIBILITY'; surface: string; visible: boolean }
  | { type: 'SET_LAST_ACTIVE_SURFACE'; surface: string }
  // The feature playing the `commands` designation wrote; the system reads the list again and publishes it
  | { type: 'COMMANDS_CHANGED' };

export const APPLICATION_SYSTEM_EVENTS = eventTypes<ApplicationClientEvent>()(
  'SET_SURFACE_VISIBILITY',
  'SET_LAST_ACTIVE_SURFACE',
  'COMMANDS_CHANGED',
);

/** The app shell is a surface that receives events like any other, though it is no tab */
export const hostEventContracts = {
  application: {
    system: { incoming: APPLICATION_SYSTEM_EVENTS, outgoing: ['SURFACE_VISIBILITY_UPDATED', 'COMMANDS_UPDATED'] },
    surface: { receives: HOST_SURFACE_EVENT_TYPES['host/application'] },
  },
  developer: { surface: { receives: [] } },
  packs: { surface: { receives: [] } },
  settings: { surface: { receives: HOST_SURFACE_EVENT_TYPES['host/settings'] } },
} satisfies PackEventContracts;
