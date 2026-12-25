import { defineFeature } from '@apackdev/sdk/define';
import { sourceControlCommands } from './be/commands.ts';
import { sourceControlSystem } from './be/system.ts';
import { trustedRepositories } from './be/trust.ts';
import { TrustedRepository } from './entities.ts';
import { flowEvents } from './flow-events.ts';
import { settings } from './settings.ts';

export const sourceControl = defineFeature({
  description: 'Review changes, commit, and manage the branches, stashes and worktrees of the repository open in Code.',
  entities: { TrustedRepository },
  settings,
  settingsIcon: 'GitCommitVertical',
  settingsLayout: [
    { title: 'Git', component: './fe/GitInUse.vue' },
    { fields: ['gitPath', 'logGitCommands'] },
    { title: 'Fetching', fields: ['autoFetchRemote', 'autoFetchIntervalSeconds'] },
    { title: 'Commits', fields: ['trailersRemovedOnCommit'] },
    { title: 'Trusted repositories', component: './fe/TrustedRepositories.vue' },
  ],
  views: { trustedRepositories },
  commands: sourceControlCommands,
  flowEvents,
  system: sourceControlSystem,
});
