// Actions over the agents.
import { defineAction, optional, text } from '@apackdev/sdk/define';

export const askAgent = defineAction({
  id: 'ask-agent',
  label: 'Ask an agent',
  description: 'Gets a short answer from your agent for short answers. It has no tools and knows only what you tell it here',
  category: 'Agents',
  params: {
    request: text({ label: 'What to ask', multiline: true }),
    system: optional(text({ label: 'Instructions', help: 'Who the agent is and how it should answer', multiline: true })),
  },
  output: { text: text({ label: 'Answer' }) },
  async run({ params, services, signal }) {
    return { text: await services.agents.ask(params.request, { system: params.system, signal }) };
  },
});
