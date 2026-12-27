// A plan an agent made, kept as an artifact of its thread: a draft until the user has answered it.
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { query, transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands } from '#features/threads/be/repository/index.ts';
import { cliService } from '#features/code/be/services/cli.ts';
import type { PlanArtifactContent } from '#features/threads/be/types.ts';

const logger = createLogger('agents');

/** What a plan calls itself, if it does */
export const headingOf = (plan: string): string | undefined => /^#\s+(.+)/m.exec(plan)?.[1].trim();

export function keepPlan(thread: IdOf, notes: string): IdOf {
  const heading = headingOf(notes);
  return chatCommands.createArtifact({
    artifactType: 'plan',
    title: heading ? `[Plan] ${heading}` : 'Implementation plan',
    content: { notes, status: 'draft' } satisfies PlanArtifactContent,
    threadId: thread,
  }).artifactId;
}

export function changePlan(plan: IdOf, change: Partial<PlanArtifactContent>): void {
  const { content } = query.ids(plan).ofType('Artifact').first(['content'])!;
  update(plan, { content: { ...(content as PlanArtifactContent), ...change } });
}

/** Notes the branch a plan was made on and the pull request of it, once they are read; a plan can be answered before */
export async function noteBranch(plan: IdOf, folder: string): Promise<void> {
  try {
    const branch = await cliService.git.readCurrentBranch({ cwd: folder });
    const pullRequest = await cliService.github.findPRForBranch(branch, { cwd: folder });
    transact(() => changePlan(plan, { branch, ...(pullRequest && { prNumber: String(pullRequest.number) }) }));
  } catch (error) {
    logger.debug('the branch of a plan could not be told', { error: errorMessage(error) });
  }
}
