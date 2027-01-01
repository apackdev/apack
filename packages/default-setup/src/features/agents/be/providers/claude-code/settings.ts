import type { AgentMode } from '../../provider.ts';
import { MODEL_SETTINGS, type SettingsSchema } from '../../settings-schema.ts';

/**
 * What the CLI calls the mode in which it asks about the most, the one in which it plans, the one in which a model checks it, and the
 * one in which it asks for the least
 */
export const ASKING = 'default';
export const PLANNING = 'plan';
export const AUTO = 'auto';
export const BYPASS = 'bypassPermissions';

export const claudeModes: readonly AgentMode[] = [
  {
    id: 'ask',
    label: 'Ask',
    means: 'asks before it changes a file or runs a command',
    settings: { permissionMode: ASKING },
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
    plans: { permissionMode: PLANNING },
  },
  {
    id: AUTO,
    label: 'Auto',
    means: 'asks a second model instead of you: that checks what it is about to do, and stops what you would not want',
    settings: { permissionMode: AUTO },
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

/** Why it can't go into a mode, by what it answers as it is told to: `Cannot set permission mode to auto: …`, or `… because …` */
export function whyNotInto(answer: string): string {
  const why = answer.replace(/^Cannot set permission mode to \w+(: | because )/, '');
  return `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
}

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
    ...MODEL_SETTINGS,
    worktree: {
      type: 'boolean',
      title: 'Worktree',
      description: 'The agent works in its own Git worktree and leaves the folder as it is.',
      default: false,
    },
  },
};
