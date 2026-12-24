import { on, action, branch, type FlowDSL } from '#features/brain/be/words.ts';

export default {
  'Command Listener': [
    on(
      'user.command',
      [
        [
          branch([
            {
              if: "$.event.data.payload.command == 'pr2md'",
              steps: [
                action('PR to Markdown', {
                  label: 'export PR',
                  map: {
                    text: '$.event.data.payload.text',
                    threadId: '$.event.data.payload.threadId',
                    references: '$.event.data.payload.references',
                  },
                }),
              ],
            },
            {
              if: "$.event.data.payload.command == 'instructions'",
              steps: [
                action('Set Instructions', {
                  label: 'set instructions',
                  map: {
                    text: '$.event.data.payload.text',
                    threadId: '$.event.data.payload.threadId',
                  },
                }),
              ],
            },
          ]),
        ],
      ],
      'Route Command',
    ),
  ],
} satisfies FlowDSL;
