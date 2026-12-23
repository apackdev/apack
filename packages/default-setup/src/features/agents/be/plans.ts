// A plan an agent made, kept as an artifact of its thread: a draft until the user has answered it.
import { createLogger } from '@apackdev/sdk/logger';
import { untypedWrite } from '@apackdev/sdk/ears';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { type EARS, transact } from '#generated/ears.ts';
import { repository } from '#generated/repository.ts';
import { services } from '#generated/services.ts';
import type { PlanArtifactContent } from '#features/threads/be/types.ts';

const logger = createLogger('agents');

/** What a plan calls itself, if it does */
export const headingOf = (plan: string): string | undefined => /^#\s+(.+)/m.exec(plan)?.[1].trim();

export function keepPlan(thread: EARS.EntityId, notes: string): EARS.EntityId {
  const heading = headingOf(notes);
  return repository.chatCommands.createArtifact({
    artifactType: 'plan',
    title: heading ? `[Plan] ${heading}` : 'Implementation Plan',
    content: { notes, status: 'draft', steps: [] } satisfies PlanArtifactContent,
    threadId: thread,
  }).artifactId;
}

export function changePlan(plan: EARS.EntityId, change: Partial<PlanArtifactContent>): void {
  untypedWrite(plan).merge('content', change);
}

/** Notes the branch a plan was made on and the pull request of it, once they are read; a plan can be answered before */
export async function noteBranch(plan: EARS.EntityId, folder: string): Promise<void> {
  try {
    const branch = await services.cli.git.readCurrentBranch({ cwd: folder });
    const pullRequest = await services.cli.github.findPRForBranch(branch, { cwd: folder });
    transact(() => changePlan(plan, { branch, ...(pullRequest && { prNumber: String(pullRequest.number) }) }));
  } catch (error) {
    logger.debug('the branch of a plan could not be told', { error: errorMessage(error) });
  }
}
