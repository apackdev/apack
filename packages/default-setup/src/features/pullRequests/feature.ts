import { defineFeature } from '@apackdev/sdk/define';
import { pullRequestCommands } from './be/commands.ts';
import { githubService } from './be/github.ts';
import { pullRequestsSystem } from './be/system.ts';

export const pullRequests = defineFeature({
  description: 'View, create and merge the pull requests of the repository open in Code, and sign in to GitHub.',
  commands: pullRequestCommands,
  system: pullRequestsSystem,
  services: { github: githubService },
});
