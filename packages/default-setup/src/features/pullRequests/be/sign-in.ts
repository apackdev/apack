// The app's own sign-in to GitHub, which its pull requests are asked with and git signs in to GitHub with. The token is
// this pack's own secret (`services.secrets.own`): another pack cannot read it, and it is in no setting, no state
// snapshot and no log. Whose it is is kept beside it, so showing that asks GitHub nothing.
import { createLogger } from '@apackdev/sdk/logger';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { agentChildEnvironment } from '#features/code/be/services/shell-environment.ts';
import { resolveGitPath } from '#features/code/be/utils/resolve-cli.ts';
import { ownSecrets } from '#generated/settings.ts';
import { githubService } from './github.ts';
import type { GitHubAccount } from './github.ts';

const logger = createLogger('github');

/** The name the sign-in is kept under, among this pack's own secrets */
const SECRET = 'github';

/** The username git sends the app's GitHub token as. GitHub takes any with a token; this one says whose it is */
export const GITHUB_TOKEN_USERNAME = 'x-access-token';

/** What is kept: the token, the scopes GitHub granted with it, and whose it is */
export interface StoredSignIn {
  token: string;
  scopes: string[];
  account: GitHubAccount;
}

/**
 * Whether the sign-in could not be read since the secrets last changed. It is not tried again until they do: every git
 * run wants it, and each try asks the system's credential store, which may put its question to the person each time
 */
let isUnreadable = false;

/** The sign-in this app holds, or `null` where it is signed out or what it holds cannot be read */
export function storedSignIn(): StoredSignIn | null {
  if (isUnreadable) return null;
  try {
    const stored = ownSecrets.get(SECRET);
    return stored === undefined ? null : (JSON.parse(stored) as StoredSignIn);
  } catch (error) {
    isUnreadable = true;
    logger.warn('The GitHub sign-in could not be read; sign in again', { error: errorMessage(error) });
    return null;
  }
}

/** The app's secrets changed, so a sign-in that could not be read is worth another try */
export function secretsChanged(): void {
  isUnreadable = false;
}

export function keepSignIn(signIn: StoredSignIn): void {
  ownSecrets.set(SECRET, JSON.stringify(signIn));
  isUnreadable = false;
}

/** Forgets the sign-in, here and in git's credential helpers. It stays valid at GitHub until the user revokes it there, which Settings says */
export function forgetSignIn(): void {
  const signIn = storedSignIn();
  ownSecrets.delete(SECRET);
  if (signIn) void forgetInGit(signIn.token, githubService.endpoints.web, agentChildEnvironment(process.env));
}

/**
 * Has git's own credential helpers forget the token, so it signs nothing in once the app has signed out. Git hands
 * a sign-in that worked to every helper the user has to keep, so a keychain may hold the app's token after a push;
 * `git credential reject`, run in `environment`, asks each helper that environment's git names to erase it. A git
 * that cannot be run leaves it there, which is said in the log; the promise settles once git has finished either way
 */
export function forgetInGit(token: string, web: string, environment: NodeJS.ProcessEnv): Promise<void> {
  const { protocol, host } = new URL(web);
  const run = execFileWhileWorking(resolveGitPath(), ['credential', 'reject'], { env: environment });
  run.child.stdin?.end(`protocol=${protocol.replace(':', '')}\nhost=${host}\nusername=${GITHUB_TOKEN_USERNAME}\npassword=${token}\n\n`);
  return run.then(
    () => undefined,
    (error: unknown) => logger.warn('Git could not be asked to forget the GitHub sign-in', { error: errorMessage(error) }),
  );
}
