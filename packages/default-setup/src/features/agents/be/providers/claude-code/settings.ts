import type { SettingsSchema } from '../../settings-schema.ts';

export const claudeSettings: SettingsSchema = {
  type: 'object',
  properties: {
    permissionMode: {
      type: 'string',
      title: 'Permissions',
      description: 'What the agent may do without asking: only read, edit files too, or anything.',
      default: 'acceptEdits',
      enum: ['default', 'acceptEdits', 'bypassPermissions'],
      'x-labels': { default: 'Ask', acceptEdits: 'Edits', bypassPermissions: 'Everything' },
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
