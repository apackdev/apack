import type { SettingsSchema } from '../../settings-schema.ts';

export const claudeSettings: SettingsSchema = {
  type: 'object',
  properties: {
    permissionMode: {
      type: 'string',
      title: 'Permissions',
      description: 'What it does without asking: only read, change files as well, or anything.',
      default: 'acceptEdits',
      enum: ['default', 'acceptEdits', 'bypassPermissions'],
      'x-labels': { default: 'Ask', acceptEdits: 'Edits', bypassPermissions: 'Everything' },
      'x-control': 'segmented',
    },
    model: {
      type: 'string',
      title: 'Model',
      description: 'A short name such as opus or sonnet, or a full one.',
      'x-placeholder': "Claude Code's own choice",
    },
    effort: {
      type: 'string',
      title: 'Effort',
      description: 'How hard it thinks about an answer. Not every model has each of these.',
      enum: ['low', 'medium', 'high', 'xhigh', 'max'],
      'x-labels': { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high', max: 'Highest' },
      'x-placeholder': "Claude Code's own choice",
    },
    worktree: {
      type: 'boolean',
      title: 'Worktree',
      description: 'It makes a git worktree for itself, and leaves the folder as it is.',
      default: false,
    },
  },
};
