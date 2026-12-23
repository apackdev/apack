// The app's sign-in to GitHub, as a window asks for it, starts it and ends it.
import { createLogger } from '@apackdev/sdk/logger';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { broadcast } from '#generated/events.ts';
import { services } from '#generated/services.ts';
import { GitHubSignInError, type GitHubAccount } from '../github.ts';
import { forgetSignIn, keepSignIn, storedSignIn } from '../sign-in.ts';
import type { SignInCode } from '../types.ts';

const logger = createLogger('github');

/** Who the app is signed in to GitHub as, from what it holds: GitHub is not asked */
export function readAccount(): GitHubAccount | null {
  return storedSignIn()?.account ?? null;
}

/**
 * Signs in: tells whoever asked the code to type at GitHub, waits for them to approve it there, and answers with the
 * account, which is news for every window too. Whoever asked ends it by no longer waiting — a cancel, or their window
 * going — and nothing is kept then
 */
export async function signIn(
  _args: object,
  { signal, progress, refuse }: CommandScope<{ unconfigured: {}; denied: {}; expired: {}; cancelled: {} }, SignInCode>,
): Promise<GitHubAccount> {
  try {
    const code = await services.github.fetchDeviceCode(signal);
    progress({ userCode: code.userCode, verificationUri: code.verificationUri, expiresAt: code.expiresAt });
    const { token, scopes } = await services.github.pollForToken(code, signal);
    const account = await services.github.fetchAccount(token, signal);
    keepSignIn({ token, scopes, account });
    logger.info(`Signed in to GitHub as ${account.login}`);
    broadcast('code', { type: 'github.ACCOUNT_CHANGED', account });
    return account;
  } catch (error) {
    const reason = error instanceof GitHubSignInError ? error.reason : 'failed';
    if (reason !== 'cancelled') logger.warn(`Signing in to GitHub failed: ${errorMessage(error)}`);
    throw reason === 'failed' ? error : refuse(reason, errorMessage(error));
  }
}

/** Forgets the sign-in, which is news for every window */
export function signOut(): void {
  forgetSignIn();
  broadcast('code', { type: 'github.ACCOUNT_CHANGED', account: null });
}
