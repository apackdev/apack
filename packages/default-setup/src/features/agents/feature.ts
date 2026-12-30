import { defineFeature } from '@apackdev/sdk/define';
import { agentAttention } from './be/attention.ts';
import { agentCommands } from './be/commands.ts';
import { agentsUnderWay } from './be/under-way.ts';
import { agentViews } from './be/views.ts';
import { AgentSession, Turn } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { agents as agentsService } from './services.ts';
import { settings } from './settings.ts';

export const agents = defineFeature({
  description: 'Run coding agents such as Claude Code and Codex in your threads.',
  entities: { AgentSession, Turn },
  settings,
  settingsIcon: 'Bot',
  settingsLayout: [
    {
      title: 'Coding agents',
      component: './fe/AgentsSettings.vue',
      fields: ['agents', 'defaultAgent', 'oneOffAgent'],
    },
    { title: 'Modes', fields: ['plansFirst'] },
    { fields: ['phases'] },
    { title: 'Usage', component: './fe/usage.vue' },
  ],
  views: agentViews,
  commands: agentCommands,
  flowEvents,
  attention: agentAttention,
  underWay: agentsUnderWay,
  services: { agents: agentsService },
  designation: 'agents',
});
