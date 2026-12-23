import type { FlowDSL } from '@apackdev/sdk/build';
import { entry, on, keepAlive, action, branch, kill } from '../../extensions/steps/flow-helpers.ts';

export default {
  'Onboarding Flow': [
    entry([action('Init Onboarding', { label: 'setup onboarding' }), keepAlive()]),
    on(
      'interactive.message.response',
      [
        [
          action('Handle Onboarding Response', {
            label: 'route-response',
            map: {
              messageId: '$.event.data.payload.messageId',
              threadId: '$.event.data.payload.threadId',
              response: '$.event.data.payload.response',
            },
          }),
          branch([
            {
              if: "$.lastStep.result.step == 'welcome'",
              steps: [
                action('Handle Welcome Step', {
                  label: 'welcome',
                  map: {
                    threadId: '$.steps[label=route-response].result.threadId',
                    response: '$.steps[label=route-response].result.response',
                  },
                }),
              ],
            },
            {
              if: "$.lastStep.result.step == 'projects'",
              steps: [
                action('Handle Projects Step', {
                  label: 'projects',
                  map: {
                    threadId: '$.steps[label=route-response].result.threadId',
                    response: '$.steps[label=route-response].result.response',
                  },
                }),
              ],
            },
            {
              if: "$.lastStep.result.step == 'import-threads'",
              steps: [
                action('Handle Import Threads Step', {
                  label: 'import-threads',
                  map: {
                    threadId: '$.steps[label=route-response].result.threadId',
                    response: '$.steps[label=route-response].result.response',
                  },
                }),
              ],
            },
            {
              if: "$.lastStep.result.step == 'pick-thread'",
              steps: [
                action('Handle Pick Thread Step', {
                  label: 'pick-thread',
                  map: {
                    threadId: '$.steps[label=route-response].result.threadId',
                    response: '$.steps[label=route-response].result.response',
                  },
                }),
              ],
            },
            {
              if: "$.lastStep.result.step == 'choose-mode'",
              steps: [
                action('Handle Choose Mode Step', {
                  label: 'choose-mode',
                  map: {
                    threadId: '$.steps[label=route-response].result.threadId',
                    response: '$.steps[label=route-response].result.response',
                  },
                }),
                kill(),
              ],
            },
            {
              if: "$.lastStep.result.step == 'complete'",
              steps: [kill('Onboarding Complete')],
            },
          ]),
        ],
      ],
      'Route Response',
    ),
    on(
      'user.message',
      [
        [
          action('Ignore Onboarding Message', {
            label: 'cancel onboarding message',
            map: {
              threadId: '$.event.data.payload.threadId',
              messageId: '$.event.data.payload.messageId',
            },
          }),
        ],
      ],
      'Ignore Message',
    ),
  ],
} satisfies FlowDSL;
