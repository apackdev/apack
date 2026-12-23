import type { SettingsSchema } from '../../settings-schema.ts';
import type { SandboxPolicy } from './protocol.ts';

export const codexSettings: SettingsSchema = {
  type: 'object',
  properties: {
    approvals: {
      type: 'string',
      title: 'Approvals',
      description: 'Who it asks before it does what the sandbox keeps from it: you, or a reviewer of its own.',
      default: 'user',
      enum: ['user', 'auto_review'],
      'x-labels': { user: 'You', auto_review: 'Its reviewer' },
      'x-control': 'segmented',
    },
    sandbox: {
      type: 'string',
      title: 'Sandbox',
      description: 'What it may change without asking: nothing, the files in its folder, or anything.',
      default: 'workspace-write',
      enum: ['read-only', 'workspace-write', 'danger-full-access'],
      'x-labels': { 'read-only': 'Read only', 'workspace-write': 'Folder', 'danger-full-access': 'Everything' },
      'x-control': 'segmented',
    },
    network: {
      type: 'boolean',
      title: 'Network',
      description: 'Whether its commands reach the network when the sandbox is the folder.',
      default: false,
    },
    webSearch: {
      type: 'string',
      title: 'Web search',
      description: 'Whether it searches the web: not at all, from pages that were kept, or as they are now.',
      default: 'cached',
      enum: ['disabled', 'cached', 'live'],
      'x-labels': { disabled: 'Off', cached: 'Cached', live: 'Live' },
      'x-control': 'segmented',
    },
    model: {
      type: 'string',
      title: 'Model',
      description: 'The name of the model it runs on.',
      'x-placeholder': "Codex's own choice",
    },
    effort: {
      type: 'string',
      title: 'Effort',
      description: 'How hard it thinks about an answer. Not every model has each of these.',
      enum: ['minimal', 'low', 'medium', 'high', 'xhigh'],
      'x-labels': { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Very high' },
      'x-placeholder': "Codex's own choice",
    },
  },
};

/** The session's settings, as each is named above */
export interface CodexSettings {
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
