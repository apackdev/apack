// The flows that this pack ships, as examples to start from: each is off until a user turns it on (Flows).
import { defineFlow, type FlowDefinition } from '@apackdev/sdk/define';

const agentFailed = defineFlow({
  id: 'agent-failed',
  label: 'Tell me when an agent fails',
  description: 'Shows the thread and what went wrong under “Needs you”',
  triggers: [
    {
      id: 'ended',
      on: { event: 'agent.turn.ended' },
      steps: [
        {
          id: 'end',
          type: 'branch',
          label: 'How did it end?',
          branches: [
            {
              label: 'It failed',
              when: { all: [{ path: '$.event.outcome', op: 'equals', value: 'failed' }] },
              steps: [
                {
                  id: 'thread',
                  type: 'action',
                  label: 'Look up its thread',
                  code: "const thread = services.data.query.ids(params.event.threadId).first(['topic']);\nreturn thread?.topic ?? 'a deleted thread';",
                },
                {
                  id: 'tell',
                  type: 'action',
                  label: 'Tell me',
                  action: 'default-setup/notify',
                  params: { title: 'An agent failed in “{{ $.steps.thread }}”', text: '$.event.error' },
                  fallbacks: { text: 'No reason was given.' },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const openThreads = defineFlow({
  id: 'open-threads',
  label: 'Summarize my open threads each weekday morning',
  description: "An agent reads the latest messages in the threads that aren't done, and says where each one stands",
  triggers: [
    {
      id: 'morning',
      on: { schedule: '0 9 * * 1-5' },
      steps: [
        {
          id: 'latest',
          type: 'action',
          label: 'Find the latest threads',
          action: 'default-setup/find-rows',
          params: { type: 'Thread', where: { archived: false }, sort: 'lastMessageTimestamp', limit: 20 },
        },
        {
          id: 'said',
          type: 'action',
          label: 'Read the latest messages in open threads',
          code: `const open = params.steps.latest.rows.filter(({ status }) => status !== 'Done');
const said = open.map(({ id, topic }) => {
  // One that waits to be sent has no place yet
  const messages = services.data.query.of('Message').where('thread', id).where('place', { gte: 0 });
  const last = messages.orderBy('place', 'desc').limit(4).all(['sender', 'text']).toReversed();
  return ['# ' + topic, ...last.map(({ sender, text }) => sender + ': ' + text.slice(0, 1000))].join('\\n');
});
return said.join('\\n\\n');`,
        },
        {
          id: 'any',
          type: 'branch',
          label: 'Are there any?',
          branches: [
            {
              label: 'Yes',
              when: { all: [{ path: '$.steps.said', op: 'not-empty' }] },
              steps: [
                {
                  id: 'summary',
                  type: 'action',
                  label: 'Summarize the threads',
                  action: 'default-setup/ask-agent',
                  params: {
                    system: 'You tell someone where their work stands, in plain words and few of them.',
                    request:
                      'These are the threads I have open, with what was said last in each. Give each one line: its name, where it stands, and what I could do next.\n\n{{ $.steps.said }}',
                  },
                },
                {
                  id: 'tell',
                  type: 'action',
                  label: 'Tell me',
                  action: 'default-setup/notify',
                  params: { title: 'Your open threads this morning', text: '$.steps.summary.text' },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

const askAboutPage = defineFlow({
  id: 'ask-about-page',
  label: 'Have an agent answer a page I tag “ask”',
  description: 'The agent reads the page and puts its answer on a subpage',
  triggers: [
    {
      id: 'tagged',
      on: { event: 'page.tagged' },
      steps: [
        {
          id: 'which',
          type: 'branch',
          label: 'Is the tag “ask”?',
          branches: [
            {
              label: 'Yes',
              when: { all: [{ path: '$.event.tag', op: 'equals', value: 'ask' }] },
              steps: [
                {
                  id: 'page',
                  type: 'action',
                  label: 'Read the page',
                  action: 'default-setup/read-page',
                  params: { page: '$.event.pageId' },
                },
                {
                  id: 'answer',
                  type: 'action',
                  label: 'Ask an agent',
                  action: 'default-setup/ask-agent',
                  params: {
                    system:
                      "You are given a page of someone's notes. Answer what it asks. Where it asks nothing, say what is missing in it. Write markdown, without a title.",
                    request: '$.steps.page.text',
                  },
                },
                {
                  id: 'put',
                  type: 'action',
                  label: 'Add the answer as a subpage',
                  action: 'default-setup/add-page',
                  params: { title: 'Answer to {{ $.steps.page.title }}', content: '$.steps.answer.text', under: '$.steps.page.id' },
                },
                {
                  id: 'tell',
                  type: 'action',
                  label: 'Tell me',
                  action: 'default-setup/notify',
                  params: { title: '“{{ $.steps.page.title }}” was answered', text: 'The answer is on a subpage.' },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

export const flows: FlowDefinition[] = [agentFailed, openThreads, askAboutPage];
