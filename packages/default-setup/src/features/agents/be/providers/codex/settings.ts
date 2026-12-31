import type { AgentMode } from '../../provider.ts';
import type { SettingsSchema } from '../../settings-schema.ts';
import type { SandboxPolicy } from './protocol.ts';

/** Codex itself has one of them, planning. The others are what its panel has one by one: who approves, and what the sandbox lets it do */
export const codexModes: readonly AgentMode[] = [
  {
    id: 'ask',
    label: 'Ask',
    means: 'reads files, and asks before it changes one',
    settings: { planning: false, approvals: 'user', sandbox: 'read-only' },
  },
  {
    id: 'edits',
    label: 'Edits',
    means: 'changes the files in its folder and runs commands there, and asks about anything else',
    settings: { planning: false, approvals: 'user', sandbox: 'workspace-write' },
  },
  {
    id: 'plan',
    label: 'Plan',
    means: 'makes a plan, and changes nothing until you approve it',
    settings: { planning: true, approvals: 'user', sandbox: 'read-only' },
    plans: true,
  },
  {
    id: 'auto',
    label: 'Auto',
    means: 'works in its folder, and has its own reviewer approve or deny anything else',
    settings: { planning: false, approvals: 'auto_review', sandbox: 'workspace-write' },
  },
  {
    id: 'everything',
    label: 'Everything',
    means:
      'does everything without asking, with no sandbox to keep it from anything. It still asks where its rules say that a person has to decide',
    settings: { planning: false, approvals: 'auto_review', sandbox: 'danger-full-access' },
    unasked: true,
  },
];

export const codexSettings: SettingsSchema = {
  type: 'object',
  properties: {
    planning: {
      type: 'boolean',
      title: 'Plan first',
      default: false,
      'x-under-message': true,
    },
    approvals: {
      type: 'string',
      title: 'Approvals',
      description: "Who approves what the sandbox doesn't allow: you, or Codex's own reviewer.",
      default: 'user',
      enum: ['user', 'auto_review'],
      'x-labels': { user: 'You', auto_review: 'Auto-review' },
      'x-control': 'segmented',
    },
    sandbox: {
      type: 'string',
      title: 'Sandbox',
      description: 'What the agent may change without asking: nothing, files in its folder, or anything.',
      default: 'workspace-write',
      enum: ['read-only', 'workspace-write', 'danger-full-access'],
      'x-labels': { 'read-only': 'Read only', 'workspace-write': 'Folder', 'danger-full-access': 'Everything' },
      'x-control': 'segmented',
    },
    network: {
      type: 'boolean',
      title: 'Network',
      description: 'Let commands use the network when the sandbox is set to Folder.',
      default: false,
    },
    webSearch: {
      type: 'string',
      title: 'Web search',
      description: 'Whether the agent searches the web: not at all, in cached pages, or live.',
      default: 'cached',
      enum: ['disabled', 'cached', 'live'],
      'x-labels': { disabled: 'Off', cached: 'Cached', live: 'Live' },
      'x-control': 'segmented',
    },
    model: {
      type: 'string',
      title: 'Model',
      description: 'The name of the model to use.',
      'x-placeholder': "Codex's default",
    },
    effort: {
      type: 'string',
      title: 'Effort',
      description: 'How much the model thinks before it answers. Not every model has every level.',
      enum: ['minimal', 'low', 'medium', 'high', 'xhigh'],
      'x-labels': { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high' },
      'x-placeholder': "Codex's default",
    },
  },
};

/** The session's settings, as each is named above */
export interface CodexSettings {
  planning: boolean;
  approvals: string;
  sandbox: string;
  network: boolean;
  webSearch: string;
  model?: string;
  effort?: string;
}

/** What a turn may touch, as the app server is told it */
export function sandboxPolicyOf({ sandbox, network }: CodexSettings, addDirs: string[]): SandboxPolicy {
  if (sandbox === 'danger-full-access') return { type: 'dangerFullAccess' };
  if (sandbox === 'read-only') return { type: 'readOnly' };
  return { type: 'workspaceWrite', writableRoots: addDirs, networkAccess: network };
}
