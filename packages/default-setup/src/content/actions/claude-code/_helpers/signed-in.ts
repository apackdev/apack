import type { AuthStatus } from '#features/code/be/services/claude-code/auth.ts';

/** Whether the CLI is signed in: a Claude subscription reports `loggedIn`, and an API key `authenticated` */
export function isSignedIn(auth: AuthStatus): boolean {
  return auth.authenticated === true || auth.loggedIn === true;
}
