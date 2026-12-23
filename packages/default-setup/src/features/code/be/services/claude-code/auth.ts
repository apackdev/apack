/** `claude auth`: whether the CLI has somebody signed in. Signing in and out is done in the CLI itself. */

import { runJson, type SubcommandOptions } from './subcommand.ts';

/** What `claude auth status --json` prints, open since the CLI may add fields */
export interface AuthStatus {
  authenticated?: boolean;
  /** Claude Max / claude.ai subscriptions return `loggedIn` instead of `authenticated`. */
  loggedIn?: boolean;
  source?: 'user' | 'project' | 'org' | 'temporary' | 'oauth';
  authMethod?: string;
  apiProvider?: string;
  account?: Record<string, unknown>;
  [key: string]: unknown;
}

export async function status(opts?: SubcommandOptions): Promise<AuthStatus> {
  return runJson<AuthStatus>(['auth', 'status', '--json'], opts);
}
