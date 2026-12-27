// The links between threads: what one is the parent of, blocks, or says the same as.
import { createLogger } from '@apackdev/sdk/events';
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import { link, query, unlink, unlinkAll } from '#generated/ears.ts';
import { ThreadRelations, type LinkedThread, type ThreadLink, type ThreadRelation } from '../types.ts';

const logger = createLogger('threads-repository');

/** The threads this one links to, by kind, and then those that block it, as `blocked by` */
export function linkedThreads(threadId: IdOf): LinkedThread[] {
  const out = query.ids(threadId).outEdges(ThreadRelations, 'Thread');
  const blockers = query.ids(threadId).inEdges('blocks', 'Thread');
  const links: ThreadLink[] = [
    ...out.map(({ relKind, targetId }) => ({ relation: relKind, id: targetId })),
    ...blockers.map(({ sourceId }) => ({ relation: 'blocked by' as const, id: sourceId })),
  ];
  const threads = query
    .ids(links.map(({ id }) => id))
    .ofType('Thread')
    .all(['shortCode', 'topic', 'status', 'timestamp']);
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  return links.map(({ relation, id }) => ({ relation, ...byId.get(id)! }));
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
    link(source, kind, target);
  }
}

/** Has a thread's links be these. One that is refused leaves the thread without any, so this is part of a unit that is undone then */
export function replaceLinks(id: IdOf, links: readonly ThreadLink[]): void {
  for (const kind of ThreadRelations) unlinkAll(id, kind);
  for (const { sourceId } of query.ids(id).inEdges('blocks')) unlink(sourceId, 'blocks', id);
  linkThreads(id, links);
}

/** Makes a thread the parent of others, in place of the one each had. One that it is below of, or that is itself, is passed over */
export function setParent(parentId: IdOf, childIds: readonly IdOf[]): { reparented: IdOf[]; skipped: IdOf[] } {
  const reparented: IdOf[] = [];
  const skipped: IdOf[] = [];
  for (const childId of childIds) {
    if (childId === parentId || threadsBetween(childId, parentId, 'parent_of')) {
      skipped.push(childId);
      continue;
    }
    for (const parent of query.ids(childId).in('parent_of', 'Thread').ids()) unlink(parent, 'parent_of', childId);
    link(parentId, 'parent_of', childId);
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
  const between = kind === 'duplicates' ? undefined : threadsBetween(target, source, kind)?.map(codeOf);
  if (!between) return;
  const via = between.length > 0 ? ` through ${between.join(', ')}` : '';
  const isAlready = kind === 'blocks' ? 'already blocks' : `is already ${between.length > 0 ? 'an ancestor' : 'the parent'} of`;
  throw refuse(`${codeOf(target)} ${isAlready} ${codeOf(source)}${via}`);
}

/** The threads on the shortest way from one to another over links of a kind, or `undefined` where there is no way */
function threadsBetween(from: IdOf, to: IdOf, kind: ThreadRelation): IdOf[] | undefined {
  const cameFrom = new Map<IdOf, IdOf>();
  let reached: readonly IdOf[] = [from];
  while (reached.length > 0 && !cameFrom.has(to)) {
    const further = query
      .ids(reached)
      .outEdges(kind, 'Thread')
      .filter(({ targetId }) => targetId !== from && !cameFrom.has(targetId));
    for (const { sourceId, targetId } of further.reverse()) cameFrom.set(targetId, sourceId);
    reached = further.map(({ targetId }) => targetId);
  }
  if (!cameFrom.has(to)) return undefined;
  const between: IdOf[] = [];
  for (let id = cameFrom.get(to)!; id !== from; id = cameFrom.get(id)!) between.unshift(id);
  return between;
}

const codeOf = (id: IdOf): string => query.ids(id).ofType('Thread').first(['shortCode'])?.shortCode ?? id;
