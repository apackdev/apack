import { defineFeature } from '@apackdev/sdk/define';
import { sourceControlCommands } from './be/commands.ts';
import { sourceControlSystem } from './be/system.ts';

export const sourceControl = defineFeature({
  description: 'The repository the Code surface is over: what changed in it, its commits, branches, stashes and worktrees.',
  commands: sourceControlCommands,
  system: sourceControlSystem,
});
