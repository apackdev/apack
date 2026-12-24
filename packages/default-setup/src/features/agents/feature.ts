import { defineFeature } from '@apackdev/sdk/define';
import { agentAttention } from './be/attention.ts';
import { agentCommands } from './be/commands.ts';
import { agentViews } from './be/views.ts';
import { AgentSession, Turn } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { agents as agentsService } from './services.ts';
import { settings } from './settings.ts';

export const agents = defineFeature({
  description: 'Coding agents: starting them, their sessions and turns, and what they ask.',
  entities: { AgentSession, Turn },
  settings,
  settingsLayout: [
    {
      title: 'Coding agents',
      component: './fe/AgentsSettings.vue',
      fields: ['agents', 'defaultAgent', 'oneOffAgent'],
    },
    { title: 'Planning', fields: ['plansFirst'] },
    { fields: ['phases'] },
    { title: 'Usage', component: './fe/usage.vue' },
  ],
  views: agentViews,
  commands: agentCommands,
  flowEvents,
  attention: agentAttention,
  services: { agents: agentsService },
  designation: 'agents',
});
