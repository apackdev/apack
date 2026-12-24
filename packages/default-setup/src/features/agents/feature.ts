import { defineFeature } from '@apackdev/sdk/define';
import { agentAttention } from './be/attention.ts';
import { agentCommands } from './be/commands.ts';
import { agentViews } from './be/views.ts';
import { AgentSession, Turn } from './entities.ts';
import { settings } from './settings.ts';

export const agents = defineFeature({
  description: 'Coding agents: starting them, their sessions and turns, and what they ask.',
  entities: { AgentSession, Turn },
  settings,
  settingsLayout: [{ fields: ['agents', 'defaultAgent', 'plansFirst', 'oneOffAgent'] }, { title: 'Usage', component: './fe/usage.vue' }],
  views: agentViews,
  commands: agentCommands,
  attention: agentAttention,
  designation: 'agents',
});
