// Actions over the agents.
import { defineAction, optional, text } from '@apackdev/sdk/define';

export const askAgent = defineAction({
  id: 'ask-agent',
  label: 'Ask an agent',
  description: 'A short answer from the agent you chose for those. It has no tools: it knows only what you tell it here',
  category: 'Agents',
  params: {
    request: text({ label: 'What to ask', multiline: true }),
    system: optional(text({ label: 'Told first', help: 'Who it is and how it should answer', multiline: true })),
  },
  output: { text: text({ label: 'Its answer' }) },
  async run({ params, services, signal }) {
    return { text: await services.agents.ask(params.request, { system: params.system, signal }) };
  },
});
