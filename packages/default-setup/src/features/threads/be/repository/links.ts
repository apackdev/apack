// The links between threads: what one is the parent of, blocks, or says the same as.
import { wouldCreateCycle } from '@apackdev/sdk/ears';
import { createLogger } from '@apackdev/sdk/logger';
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/repositories';
import type { IdOf } from '@apackdev/sdk/define';
import { query, write } from '#generated/ears.ts';
import { ThreadRelations, type LinkedThread, type ThreadLink, type ThreadLinkRelation, type ThreadRelation } from '../types.ts';

const logger = createLogger('threads-repository');

/** The threads this one links to, by kind, and then those that block it, as `blocked by` */
export function linkedThreads(threadId: IdOf): LinkedThread[] {
  const out = query.ids(threadId).outEdges(ThreadRelations, 'Thread');
  const blockers = query.ids(threadId).inEdges('blocks', 'Thread');
  const links: ThreadLink[] = [
    ...out.map(({ kind, target }) => ({ relation: kind as ThreadLinkRelation, id: target })),
    ...blockers.map(({ source }) => ({ relation: 'blocked by' as const, id: source })),
  ];
  return links.flatMap(({ relation, id }) => {
    const thread = query.ids(id).ofType('Thread').pickOne(['shortCode', 'topic', 'status', 'timestamp']);
    return thread ? [{ relation, ...thread }] : [];
  });
}

/**
 * Links a thread to others, `blocked by` being the other one's `blocks`. A link that would close a loop is refused, and one to
 * a thread that is gone is passed over: a form may have been open while that was deleted, and is to be saved all the same
 */
export function linkThreads(id: IdOf, links: readonly ThreadLink[]): void {
  for (const { relation, id: other } of links) {
    if (!query.ids(other).exists()) {
      logger.warn('Skipped a link to a thread that no longer exists', { threadId: id, linked: other, relation });
      continue;
    }
    const [source, kind, target] = relation === 'blocked by' ? ([other, 'blocks', id] as const) : ([id, relation, other] as const);
    refuseLoop(source, kind, target);
    write(source).link(kind, target);
  }
}

/** Has a thread's links be these. One that is refused leaves the thread without any, so this is part of a unit that is undone then */
export function replaceLinks(id: IdOf, links: readonly ThreadLink[]): void {
  for (const { kind, target } of query.ids(id).outEdges(ThreadRelations)) write(id).unlink(kind, target);
  for (const { source } of query.ids(id).inEdges('blocks')) write(source).unlink('blocks', id);
  linkThreads(id, links);
}

/** Takes a thread that is being deleted out of every link there is to it or from it */
export function removeLinks(id: IdOf): void {
  for (const { kind, target } of query.ids(id).outEdges(ThreadRelations)) write(id).unlink(kind, target);
  for (const { kind, source } of query.ids(id).inEdges(ThreadRelations)) write(source).unlink(kind, id);
}

/** Makes a thread the parent of others, in place of the one each had. One that it is below of, or that is itself, is passed over */
export function setParent(parentId: IdOf, childIds: readonly IdOf[]): { reparented: IdOf[]; skipped: IdOf[] } {
  const reparented: IdOf[] = [];
  const skipped: IdOf[] = [];
  for (const childId of childIds) {
    if (childId === parentId || wouldCreateCycle(parentId, childId, ['parent_of'])) {
      skipped.push(childId);
      continue;
    }
    for (const parent of query.ids(childId).in('parent_of', 'Thread').ids()) write(parent).unlink('parent_of', childId);
    write(parentId).link('parent_of', childId);
    reparented.push(childId);
  }
  return { reparented, skipped };
}

/** Refuses a link that would close a loop, naming the threads it goes through: "THR-3 already blocks THR-1 through THR-2" */
function refuseLoop(source: IdOf, kind: ThreadRelation, target: IdOf): void {
  const refuse = (message: string) => new RepositoryError(message, RepositoryErrorCode.VALIDATION_ERROR);
  if (source === target) {
    const verb = { blocks: 'block', parent_of: 'be the parent of', duplicates: 'duplicate' }[kind];
    throw refuse(`${codeOf(source)} can't ${verb} itself`);
  }
  if (kind === 'duplicates' || !wouldCreateCycle(source, target, [kind])) return;
  const between = (query.ids(target).pathTo(source, kind).ids() as IdOf[]).slice(1, -1).map(codeOf);
  const via = between.length > 0 ? ` through ${between.join(', ')}` : '';
  const isAlready = kind === 'blocks' ? 'already blocks' : `is already ${between.length > 0 ? 'an ancestor' : 'the parent'} of`;
  throw refuse(`${codeOf(target)} ${isAlready} ${codeOf(source)}${via}`);
}

const codeOf = (id: IdOf): string => query.ids(id).ofType('Thread').pickOne(['shortCode'])?.shortCode ?? id;
