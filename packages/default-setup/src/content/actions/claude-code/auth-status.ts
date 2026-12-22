/**
 * Claude Code Auth Status — reports whether the CLI is authenticated.
 *
 * Drives `services.cli.claudeCode.authStatus()` which shells out to
 * `claude auth status --json`. Useful for a provider settings panel or a
 * preflight check in flows that want to fail fast on an unauthenticated CLI.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '#generated/services.ts';
import { isSignedIn } from './_helpers/signed-in.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'Claude Code Auth Status',
  description: 'Report whether the Claude Code CLI is currently authenticated.',
  category: 'claude-code',
  input: {},
};

export async function action(
  _params: Record<string, never>,
  services: Services,
) {
  try {
    const status = await services.cli.claudeCode.authStatus();
    return {
      success: true,
      authenticated: isSignedIn(status),
      source: status.source,
      raw: status,
    };
  } catch (err) {
    return {
      success: false,
      authenticated: false,
      error: messageOf(err, 'Failed to check Claude Code auth status'),
    };
  }
}
