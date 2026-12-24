import type { FlowDSL } from '@apackdev/sdk/build';
import { entry, keepAlive, subflow } from '#extensions/steps/flow-helpers.ts';

export default {
  'Root Flow': {
    root: true,
    tracks: [
      entry(
        [subflow('Command Listener', { label: 'start command listener' })],
        // It goes on, and what it started with it, until the app is closed
        [keepAlive()],
      ),
    ],
  },
} satisfies FlowDSL;
