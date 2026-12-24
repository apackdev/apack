import type { SystemOf } from '@apackdev/sdk/define';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { state } from '#generated/state.ts';
import type { Contract } from './contract.ts';
import { hear, start, stop } from './run.ts';

export interface BrainShape {
  data: { isWindowThere: boolean };
}

export const brainSystem: SystemOf<Contract, BrainShape> = state<
  BrainShape,
  Contract['incoming'] | Extract<HostLifecycleEvents, { type: 'CLIENT_CONNECTED' | 'DATA_REPLACED' }>
>()({
  data: { isWindowThere: false },
  setup: () => {
    start();
    return stop;
  },
  on: {
    TRIGGER_BRAIN_EVENT: ({ eventType, payload }) => hear(eventType, payload),
    CLIENT_CONNECTED: (_event, { data }) => {
      if (data.isWindowThere) return;
      hear('client.ready');
      return { data: { isWindowThere: true } };
    },
    // A reset has the first setup from its start, and a backup goes on where it was
    DATA_REPLACED: (_event, { data }) => {
      start();
      if (data.isWindowThere) hear('client.ready');
    },
  },
});
