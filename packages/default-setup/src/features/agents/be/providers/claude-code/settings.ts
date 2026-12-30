import type { SettingsSchema } from '../../settings-schema.ts';

/** The mode in which it asks for as little as it can */
export const BYPASS = 'bypassPermissions';

export const claudeSettings: SettingsSchema = {
  type: 'object',
  properties: {
    permissionMode: {
      type: 'string',
      title: 'Permissions',
      description: 'What the agent may do without asking: only read the files in its folder, edit them too, or nearly anything.',
      default: 'acceptEdits',
      enum: ['default', 'acceptEdits', BYPASS],
      'x-labels': { default: 'Ask', acceptEdits: 'Edits', [BYPASS]: 'Everything' },
      'x-control': 'segmented',
    },
    model: {
      type: 'string',
      title: 'Model',
      description: 'A short name such as opus or sonnet, or a full model name.',
      'x-placeholder': "Claude Code's default",
    },
    effort: {
      type: 'string',
      title: 'Effort',
      description: 'How much the model thinks before it answers. Not every model has every level.',
      enum: ['low', 'medium', 'high', 'xhigh', 'max'],
      'x-labels': { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high', max: 'Highest' },
      'x-placeholder': "Claude Code's default",
    },
    worktree: {
      type: 'boolean',
      title: 'Worktree',
      description: 'The agent works in its own Git worktree and leaves the folder as it is.',
      default: false,
    },
  },
};
