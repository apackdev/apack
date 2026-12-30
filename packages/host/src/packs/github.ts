/**
 * GitHub requests for installing packs and for finding newer ones, and newer versions of the app. A GITHUB_TOKEN (or
 * GH_TOKEN) in the environment authenticates them unless they are to be anonymous, which reaches private repositories and
 * raises the API rate limit; failures name the cause instead of looking like "no release".
 */

import { errorMessage } from '@apackdev/sdk/utils/pure';

/** Metadata requests: a release list or a manifest, small enough that a slow one is a stuck one. */
const BUDGET_MS = 10_000;

/**
 * Downloads: a pack archive is a few megabytes, so this covers a slow connection while still
 * failing a stalled download instead of hanging the install. It bounds the body too, since the
 * signal aborts the response while it's being read.
 */
export const DOWNLOAD_TIMEOUT_MS = 120_000;

export function githubToken(): string | undefined {
  return process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
}

export type GitHubFailure = 'rate-limited' | 'not-found' | 'unauthorized' | 'failed';

/** What a person is told of a request that got no answer, or of an answer that broke off */
export const unreachable = (cause: unknown): string =>
  `GitHub couldn't be reached (${errorMessage(cause)}). Check your connection and try again.`;

/** The variable a token came from, so a message names the one the user actually set */
const tokenVar = (): string | undefined => (process.env.GITHUB_TOKEN ? 'GITHUB_TOKEN' : process.env.GH_TOKEN ? 'GH_TOKEN' : undefined);

export class GitHubRequestError extends Error {
  readonly reason: GitHubFailure;
  readonly status?: number;
  constructor(message: string, reason: GitHubFailure, status?: number) {
    super(message);
    this.name = 'GitHubRequestError';
    this.reason = reason;
    this.status = status;
  }
}

function headers(accept: string, token: string | undefined): Record<string, string> {
  return {
    Accept: accept,
    'User-Agent': 'apack',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Writes the time of day as the kit's `formatTime` does, which this side can't import */
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

interface GitHubRequest {
  accept?: string;
  timeoutMs?: number;
  /** Sends no token, whichever the environment has: for what the app asks for by itself, and not because a person did */
  isAnonymous?: boolean;
}

/** Fetches a GitHub URL, throwing GitHubRequestError with the cause when it doesn't succeed. */
export async function githubFetch(
  url: string,
  { accept = 'application/vnd.github+json', timeoutMs = BUDGET_MS, isAnonymous = false }: GitHubRequest = {},
): Promise<Response> {
  const token = isAnonymous ? undefined : githubToken();
  let response: Response;
  try {
    response = await fetch(url, { headers: headers(accept, token), signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw new GitHubRequestError(unreachable(err), 'failed');
  }
  if (response.ok) return response;

  // Where a token could change it, what is said names the documented variable. An anonymous request would send none
  const advice = (text: string) => (token === undefined && !isAnonymous ? text : '');
  if ((response.status === 403 || response.status === 429) && response.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    const when = Number.isFinite(reset) && reset > 0 ? ` until ${clock.format(new Date(reset * 1000))}` : '';
    const usedUp = `GitHub's API rate limit is used up${when}`;
    throw new GitHubRequestError(`${usedUp}${advice('. To raise it, set GITHUB_TOKEN.')}`, 'rate-limited', response.status);
  }
  // A secondary rate limit: too many requests too quickly, with quota to spare
  if (response.status === 403 || response.status === 429) {
    const retryAfter = Number(response.headers.get('retry-after'));
    const when = Number.isFinite(retryAfter) && retryAfter > 0 ? ` Try again in ${retryAfter} s.` : ' Try again in a minute.';
    throw new GitHubRequestError(`GitHub is rate limiting these requests.${when}`, 'rate-limited', response.status);
  }
  if (response.status === 401) {
    throw new GitHubRequestError(
      token
        ? `GitHub rejected the ${tokenVar()} (401)`
        : `GitHub needs a token for this request (401)${advice('. To give one, set GITHUB_TOKEN.')}`,
      'unauthorized',
      401,
    );
  }
  if (response.status === 404) {
    throw new GitHubRequestError(
      token
        ? `${url} wasn't found, or your token has no access to it`
        : `${url} wasn't found${advice(". If it's private, set GITHUB_TOKEN to a token that has access to it.")}`,
      'not-found',
      404,
    );
  }
  throw new GitHubRequestError(`GitHub request to ${url} failed: ${response.status} ${response.statusText}`, 'failed', response.status);
}

export interface GitHubReleaseAsset {
  name: string;
  /** API URL; with a token it downloads assets of private repositories too */
  url?: string;
  browser_download_url: string;
}

/** Downloads a release asset: through the API when authenticated, else its public download URL. */
export function fetchReleaseAsset(asset: GitHubReleaseAsset): Promise<Response> {
  return githubToken() && asset.url
    ? githubFetch(asset.url, { accept: 'application/octet-stream', timeoutMs: DOWNLOAD_TIMEOUT_MS })
    : githubFetch(asset.browser_download_url, { accept: 'application/octet-stream', timeoutMs: DOWNLOAD_TIMEOUT_MS });
}
