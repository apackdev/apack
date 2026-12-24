// The application system's contract: what it receives, and what it sends its surface.
import type { HostSurfaceEvents } from '@apackdev/sdk/events';

export type ApplicationClientEvent =
  | { type: 'SET_SURFACE_VISIBILITY'; surface: string; visible: boolean }
  | { type: 'SET_LAST_ACTIVE_SURFACE'; surface: string };

export type Contract = {
  incoming: ApplicationClientEvent;
  outgoing: HostSurfaceEvents['host/application'];
};
