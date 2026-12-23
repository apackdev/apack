import { defineFeature } from '@apackdev/sdk/define';
import { pullRequestCommands } from './be/commands.ts';
import { githubService } from './be/github.ts';
import { pullRequestsSystem } from './be/system.ts';

export const pullRequests = defineFeature({
  description: 'The pull requests of the repository the Code surface is over, and the sign-in to GitHub they are read with.',
  commands: pullRequestCommands,
  system: pullRequestsSystem,
  services: { github: githubService },
});
