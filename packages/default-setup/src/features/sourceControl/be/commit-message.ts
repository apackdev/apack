// A commit message for what is about to be committed, written by the agent that gives short answers.
import { askOnce } from '#features/agents/be/one-off.ts';
import { promptText } from '#features/agents/be/prompts.ts';

/** The most of a diff the agent is given, in characters */
const MOST = 40_000;

export interface CommitToDescribe {
  diff: string;
  branch: string;
  /** The name of the repository's folder */
  repoName: string;
  signal: AbortSignal;
}

export async function writeCommitMessage({ diff, branch, repoName, signal }: CommitToDescribe): Promise<string> {
  if (!diff.trim()) throw new Error('There are no changes to write a commit message for.');
  const given = diff.length > MOST ? `${diff.slice(0, MOST)}\n... (truncated)` : diff;
  const answer = await askOnce({
    system: 'Output ONLY the commit message. No preamble, no markdown, no backticks, no quotes.',
    text: await promptText('commit-message', { diff: given, branch, repoName }),
    signal,
  });
  const message = withoutWrapping(answer);
  if (!message) throw new Error("The agent's answer had no commit message. Try again.");
  return message;
}

/** The message in an answer, without what an agent puts around it though it is told not to */
function withoutWrapping(answer: string): string {
  const said = answer
    .trim()
    .replace(/^sure\b[,!.]?\s*/i, '')
    .replace(/^here(?:'s| is) (?:(?:a|the|your) )?(?:commit )?message:?\s*/i, '')
    .replace(/^```\w*\n([^]*?)\n?```$/, '$1')
    .trim();
  // Quotes that have the same one between them are the message's own
  return /^(["'`])(?:(?!\1)[^])*\1$/.test(said) ? said.slice(1, -1).trim() : said;
}
