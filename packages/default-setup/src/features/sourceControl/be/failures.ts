// What a person is told of a git command that failed, and what the panel can do about it.
import { GitError, GitUnusableError, HookRefusedError, UnsafeOwnershipError, UntrustedError } from '@apackdev/git';
import type { GitFailure } from './types.ts';

/** What the user can do about a git that cannot be used */
const WHAT_TO_DO = {
  'git-not-found': 'Install Git from git-scm.com, or set its path in Settings → Source control.',
  'developer-tools-missing':
    'Install them with "xcode-select --install", or install Git another way and set its path in Settings → Source control.',
  'git-too-old': 'Update Git, or set the path of a newer version in Settings → Source control.',
} as const;

/** A failure whose words, or what can be done about it, are settled where it happened */
export class SettledFailure extends Error {
  readonly failure: GitFailure;

  constructor(message: string, failure: GitFailure = {}) {
    super(message);
    this.name = 'SettledFailure';
    this.failure = failure;
  }
}

/** What went wrong, in git's words or in plainer ones where there are some, and why it did where git said */
export function failureOf(error: unknown): { message: string; failure: GitFailure } {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof SettledFailure) return { message, failure: error.failure };
  const code = error instanceof GitError && error.code ? { code: error.code } : {};
  // Refused before git was run: what the repository would have had it run, for the panel to ask about
  if (error instanceof UntrustedError && error.repository) {
    return { message, failure: { ...code, trust: { repository: error.repository, asks: error.asks } } };
  }
  // Refused by git for who owns the repository: the path it named, for the panel to offer to trust
  if (error instanceof UnsafeOwnershipError) return { message, failure: { ...code, ownership: { directory: error.directory } } };
  // Refused by a hook of the repository's, and said as the hook's
  if (error instanceof HookRefusedError) {
    return {
      message: `The ${error.hook} hook failed (exit code ${error.exitCode}).`,
      failure: { ...code, hook: { name: error.hook, exitCode: error.exitCode, output: error.output.trim() } },
    };
  }
  if (error instanceof GitUnusableError) return { message: `${message} ${WHAT_TO_DO[error.unusable.code]}`, failure: code };
  return { message, failure: code };
}
