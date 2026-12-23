/**
 * CDX: Update Session Settings — persists Codex approval/sandbox choices
 * and auto-approves pending tool requests when switching to auto_review.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import { allowPendingTools, persistCodexState, type CodexThreadState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Update Session Settings',
  description: 'Persists Codex session settings to thread context.',
  category: 'codex',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    approvalMode: { type: 'string', description: 'Codex approval review mode', required: false },
    sandbox: { type: 'string', description: 'Codex sandbox mode', required: false },
    networkAccess: { type: 'boolean', description: 'Enable network in workspace-write sandbox', required: false },
    webSearch: { type: 'string', description: 'Web search mode: live, cached, disabled', required: false },
  },
};

/** What each setting may be, of what a caller asks for by name */
const APPROVAL_MODES = ['user', 'auto_review'] as const satisfies CodexThreadState['approvalMode'][];
const SANDBOX_MODES = ['read-only', 'workspace-write', 'danger-full-access'] as const satisfies CodexThreadState['sandbox'][];
const WEB_SEARCH_MODES = ['live', 'cached', 'disabled'] as const satisfies CodexThreadState['webSearch'][];

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, networkAccess, ...asked } = params as {
    threadId: string;
    approvalMode?: string;
    sandbox?: string;
    networkAccess?: boolean;
    webSearch?: string;
  };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const approvalMode = APPROVAL_MODES.find((mode) => mode === asked.approvalMode);
  const sandbox = SANDBOX_MODES.find((mode) => mode === asked.sandbox);
  const webSearch = WEB_SEARCH_MODES.find((mode) => mode === asked.webSearch);
  if (asked.approvalMode && !approvalMode) return { success: false, reason: 'invalid approvalMode' };
  if (asked.sandbox && !sandbox) return { success: false, reason: 'invalid sandbox' };

  const patch: CodexThreadState = {};
  if (approvalMode) patch.approvalMode = approvalMode;
  if (sandbox) patch.sandbox = sandbox;
  if (networkAccess !== undefined) {
    patch.networkAccess = !!networkAccess;
  }
  if (asked.webSearch && !webSearch) return { success: false, reason: 'invalid webSearch' };
  if (webSearch) patch.webSearch = webSearch;
  if (Object.keys(patch).length === 0) return { success: false, reason: 'nothing to update' };

  persistCodexState(services, threadId, patch);
  if (approvalMode === 'auto_review') allowPendingTools(services, threadId);

  // Apply config-level settings via app-server
  const { codex } = services;
  if (networkAccess !== undefined) {
    try {
      await codex.writeConfigValue({ keyPath: 'sandbox_workspace_write.network_access', value: networkAccess, mergeStrategy: 'replace' });
    } catch {
      /* app-server may not be ready */
    }
  }
  if (webSearch) {
    try {
      const value = webSearch === 'cached' ? null : webSearch;
      await codex.writeConfigValue({ keyPath: 'web_search', value, mergeStrategy: 'replace' });
    } catch {
      /* app-server may not be ready */
    }
  }

  return { success: true };
}
