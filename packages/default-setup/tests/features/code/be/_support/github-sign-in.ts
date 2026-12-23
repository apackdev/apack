// How the pack reaches GitHub in a test: at a stand-in on this machine, as it does at github.com
import { onTestFinished } from 'vitest';
import { createGitHubSignIn, githubService } from '#features/code/be/services/github.ts';

/** Has the pack sign in to GitHub, and ask its API, where `options` say, until the current test is over */
export function signInWith(options: Parameters<typeof createGitHubSignIn>[0]): void {
  const atGitHub = { ...githubService };
  Object.assign(githubService, createGitHubSignIn(options));
  onTestFinished(() => {
    Object.assign(githubService, atGitHub);
  });
}
