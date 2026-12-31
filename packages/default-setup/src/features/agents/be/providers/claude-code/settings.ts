import type { AgentMode } from '../../provider.ts';
import type { SettingsSchema } from '../../settings-schema.ts';

/** What the CLI calls the mode in which it plans, and the one in which it asks for as little as it can */
export const PLANNING = 'plan';
export const BYPASS = 'bypassPermissions';

export const claudeModes: readonly AgentMode[] = [
  {
    id: 'ask',
    label: 'Ask',
    means: 'asks before it changes a file or runs a command',
    settings: { permissionMode: 'default' },
  },
  {
    id: 'edits',
    label: 'Edits',
    means: 'changes the files in its folder, and asks about anything else',
    settings: { permissionMode: 'acceptEdits' },
  },
  {
    id: 'plan',
    label: 'Plan',
    means: 'makes a plan, and changes nothing until you approve it',
    settings: { permissionMode: PLANNING },
    plans: true,
  },
  {
    id: 'auto',
    label: 'Auto',
    means: 'asks nobody: a second model checks what it is about to do, and stops what you would not want',
    settings: { permissionMode: 'auto' },
  },
  {
    id: 'everything',
    label: 'Everything',
    means:
      'does nearly everything without asking. It still asks before a command that could remove your home folder or the whole disk, and where your own permission rules say so',
    settings: { permissionMode: BYPASS },
    unasked: true,
  },
];

export const claudeSettings: SettingsSchema = {
  type: 'object',
  properties: {
    permissionMode: {
      type: 'string',
      title: 'Mode',
      default: 'acceptEdits',
      enum: claudeModes.map(({ settings }) => String(settings.permissionMode)),
      'x-labels': Object.fromEntries(claudeModes.map(({ settings, label }) => [settings.permissionMode, label])),
      'x-under-message': true,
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
