// Keeping projections in step. A write that changes what one derives from runs it in the write's own unit, so a row and
// what's derived from it commit together. Anything else, a commit from another process or one that went past the
// projection, is caught up on from what the database says changed since the projection's cursor, in chunks, so a
// backlog never holds a write up for longer than one chunk. The database keeps the cursor, which moves in the same unit
// as what it derives, so a crash can't leave the two apart.
import { isEarsError, type ChangedEntities, type ChangedPosition, type CommitDelta, type EarsEngine } from '@elmdb/ears';
import type { AppEars } from '../ears/index.ts';
import type { ProjectionDefinition } from '../framework/projections.ts';
import { _isHostBound, boundHost } from './host-runtime.ts';
import { createLogger } from '../logger/index.ts';

const logger = createLogger('projections');

/** How many entities one unit applies */
const CHUNK = 500;

/**
 * How many commits a cursor may stand behind while nothing it follows changes, before it is moved on all the same. The
 * database keeps what changed since the oldest cursor, but only so much of it: one left further behind could no longer
 * be told what it missed, and everything would be derived again
 */
const IDLE_COMMITS = 1000;

/** Another process committed while a chunk was read: its unit wrote nothing, and is run again on what is there now */
const isConflict = (error: unknown): boolean => isEarsError(error) && (error.code === 'CURSOR_MOVED' || error.code === 'WRITE_CONFLICT');

/** How often in a row a chunk is run again at once after a conflict, before it waits for the next catch-up */
const MAX_CONFLICT_RETRIES = 8;

/** On an engine that has projections: a cursor has one owner */
const INSTALLED = Symbol('apack.projectionsInstalled');

interface Declared {
  name: string;
  projection: ProjectionDefinition;
}
/**
 * The commits of a projection's own catch-up units since its cursor last reached the end. A projection may write the
 * types it derives from (Pages writes the links that a text holds into the same row), so what changed after its own units
 * has those entities in it again, and a projection rewriting what it derives would never reach the end. What its own
 * unit changed last it has derived already, so it skips those; another projection doesn't
 */
type OwnUnits = Set<number>;

/**
 * A full pass under way: every entity of the projection's types, a chunk per unit. It is over the rows that were there
 * as it began and not over what changed, of which the database keeps no more than cursors need. The cursor stays at the
 * commit that the pass began with, so what changed while it ran, destroys included, is applied as any backlog is
 */
interface Pass {
  /** The commit it began with, by which the cursor names it: `Cursor.pass` */
  began: number;
  /** What there was to apply as it began */
  ids: readonly string[];
  /** How many of them are applied */
  applied: number;
}

/** What is known of a projection between its units, and gone with the process: a pass that this cuts short starts over */
interface Progress {
  own: OwnUnits;
  pass?: Pass;
}

/** What a chunk did, for `Progress` once it has committed */
interface Step {
  more: boolean;
  /** Whether nothing of what the projection's own units wrote before can be met again */
  atEnd?: true;
  /** What a full pass that begins with this unit has to apply */
  toPass?: readonly string[];
  /** How many of the pass's ids this unit applied, and whether they were the last */
  passed?: { count: number; isLast: boolean };
}

/** Where a projection has read to. While `pass` is there, a full pass that began with that commit is under way */
interface Cursor {
  position: ChangedPosition;
  pass?: number;
}

const declared = (): readonly Declared[] => (_isHostBound() ? boundHost().packs.projections() : []);
const typeOf = (id: string) => id.slice(0, id.indexOf('-'));
const versionOf = (projection: ProjectionDefinition) => projection.version ?? 1;
const START: ChangedPosition = { sequence: 0 };

/** The ids of what changed, without those whose last change was the projection's own unit */
const notOwn = (changed: ChangedEntities, own: OwnUnits) => changed.ids.filter((_, index) => !own.has(changed.sequences[index]!));

/** The cursor of a projection in the unit that is open, and what moves it on. `undefined` for one never run, or of another version */
function cursorOf(engine: EarsEngine, { name, projection }: Declared) {
  const token = engine.admin.cursor(`projection:${name}`);
  const version = versionOf(projection);
  const { value } = token;
  // A unit moves a cursor once, as it ends, so no cursor read here is at `'thisCommit'` still
  const at: Cursor | undefined =
    value?.version === version && value.position !== 'thisCommit'
      ? { position: value.position, ...(typeof value.pass === 'number' && { pass: value.pass }) }
      : undefined;
  const move = (position: ChangedPosition | 'thisCommit', pass?: number | 'thisCommit') =>
    engine.admin.advanceCursor(token, { position, version, ...(pass !== undefined && { pass }) });
  return { at, move };
}

/** The ids of the types `from` names that a unit changed: a row, or either end of a link */
function changedIn({ entities, edges }: CommitDelta, from: ReadonlySet<string>): string[] {
  const ids = new Set<string>();
  for (const { id, typeName } of entities) if (from.has(typeName)) ids.add(id);
  for (const { sourceId, targetId } of edges) for (const id of [sourceId, targetId]) if (from.has(typeOf(id))) ids.add(id);
  return [...ids];
}

/**
 * In a write's unit: applies what the write changed of the projection's types, and what changed before it since the
 * cursor when that is a chunk or less. Answers whether more is left for a catch-up
 */
function inWrite(engine: EarsEngine, { name, projection }: Declared, mine: readonly string[], own: OwnUnits): boolean {
  const { at, move } = cursorOf(engine, { name, projection });
  const changed = at && at.pass === undefined ? engine.admin.changedSince(projection.from, at.position, CHUNK) : undefined;
  if (!changed?.complete || !changed.done) {
    // A first run, a new version, a pass under way or a backlog: the write applies its own and leaves the rest to a
    // catch-up, which hears of these entities again
    projection.apply(mine);
    return true;
  }
  projection.apply([...new Set([...notOwn(changed, own), ...changed.destroyed, ...mine])]);
  move('thisCommit');
  return false;
}

/** In a unit of its own: one chunk of catching up */
function chunk(engine: EarsEngine, { name, projection }: Declared, { own, pass }: Progress): Step {
  const { at, move } = cursorOf(engine, { name, projection });
  const { from } = projection;
  if (at?.pass !== undefined && pass) {
    // The cursor names another: another process has begun one since, and is at it
    return at.pass === pass.began ? passChunk(engine, projection, pass, move) : { more: false };
  }
  const seen = at && at.pass === undefined ? engine.admin.changedSince(from, at.position, CHUNK) : undefined;
  if (!at || !seen?.complete) {
    // A first run, a new version, a pass that ended with its process, or what changed can't all be known
    projection.reset?.();
    move(START, 'thisCommit');
    return { more: true, atEnd: true, toPass: engine.query.ofTypes(from, { includeTrashed: true }).ids() };
  }
  const isIdle = seen.done && seen.destroyed.length === 0 && notOwn(seen, own).length === 0;
  if (isIdle && engine.lastCommit() - at.position.sequence < IDLE_COMMITS) return { more: false };
  // From its first write on, a unit is the only one that writes and sees all that was committed: so it writes, and reads
  // again. What another process commits while this one only read would come before its commit, and the cursor pass it by
  move(at.position);
  const changed = engine.admin.changedSince(from, at.position, CHUNK);
  const { move: moveOn } = cursorOf(engine, { name, projection });
  // Trimmed meanwhile: the next chunk begins a pass
  if (!changed.complete) return { more: true };
  const ids = [...notOwn(changed, own), ...changed.destroyed];
  if (ids.length > 0) projection.apply(ids);
  if (!changed.done) {
    moveOn(changed.next);
    return { more: true };
  }
  // Past every unit of its own: none can be read again once this unit commits
  moveOn('thisCommit');
  return { more: false, atEnd: true };
}

/** One chunk of a full pass, whose last leaves the cursor at the commit that the pass began with */
function passChunk(
  engine: EarsEngine,
  projection: ProjectionDefinition,
  { began, ids, applied }: Pass,
  move: (position: ChangedPosition, pass?: number) => void,
): Step {
  const mine = ids.slice(applied, applied + CHUNK);
  if (mine.length > 0) projection.apply(mine);
  if (applied + mine.length < ids.length) {
    // The cursor stays where it is, and is written all the same: that is what another process's pass would trip over
    move(START, began);
    return { more: true, passed: { count: mine.length, isLast: false } };
  }
  move({ sequence: began });
  // What changed during the pass is caught up on next, unless that can't be known either: then the next catch-up starts
  // another pass, rather than this one going round for good
  return {
    more: engine.admin.changedSince(projection.from, { sequence: began }, 1).complete,
    passed: { count: mine.length, isLast: true },
  };
}

/** What keeps an engine's projections in step: installed once per engine, and asked to catch up when anything may be behind */
export interface ProjectionRunner {
  /**
   * Brings every projection up to what changed since its cursor, a chunk per unit, giving the event loop back between
   * chunks. One already running runs again once it finishes rather than twice at once, and this resolves then. A
   * projection that throws keeps its cursor, to try again next time, and holds up no other
   */
  catchUp(): Promise<void>;
}

/**
 * Runs the bound app's projections in the unit of every write that changes what they derive from. `apart` runs a catch-up as
 * no part of the code whose write asked for it: that may be ended before the catch-up is through, and would then write no more
 *
 * @internal
 */
export function _installProjections({
  engine,
  ears,
  apart = (run) => run(),
}: {
  engine: EarsEngine;
  ears: AppEars;
  apart?: <T>(run: () => T) => T;
}): ProjectionRunner {
  if (INSTALLED in engine) {
    throw new Error("Projections are already installed on this engine; only one consumer may own an engine's cursors");
  }
  Object.defineProperty(engine, INSTALLED, { value: true });
  const known = new Map<string, Progress>();
  const progressOf = (name: string): Progress => {
    let progress = known.get(name);
    if (!progress) known.set(name, (progress = { own: new Set() }));
    return progress;
  };
  /**
   * Takes in what a chunk did, once it has committed: a unit that was refused leaves its number to the next commit,
   * whose writes the projection would then pass over as its own
   */
  const settle = (progress: Progress, { atEnd, toPass, passed }: Step, sequence: number | null) => {
    if (atEnd) progress.own.clear();
    if (sequence !== null) progress.own.add(sequence);
    if (toPass && sequence !== null) progress.pass = { began: sequence, ids: toPass, applied: 0 };
    if (passed && progress.pass) progress.pass.applied += passed.count;
    if (passed?.isLast) delete progress.pass;
  };
  let running: Promise<void> | undefined;
  let again = false;
  const pass = async () => {
    for (const each of declared()) {
      const progress = progressOf(each.name);
      let conflicts = 0;
      for (;;) {
        let step: Step;
        try {
          const { value, sequence } = ears.commit(() => chunk(engine, each, progress), { runBeforeCommit: false });
          step = value;
          settle(progress, step, sequence);
        } catch (error) {
          // Closed before a queued catch-up or between two chunks: nothing is left to catch up on
          if (isEarsError(error) && error.code === 'CLOSED') {
            again = false;
            return;
          }
          if (isConflict(error) && conflicts < MAX_CONFLICT_RETRIES) {
            conflicts++;
            continue;
          }
          logger.error(`Catching up the projection ${each.name} failed, and it will try again:`, error as Error);
          break;
        }
        conflicts = 0;
        if (!step.more) break;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  };
  const catchUp = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    running = apart(async () => {
      try {
        do {
          again = false;
          await pass();
        } while (again);
      } finally {
        // Cleared as the last pass ends, in the same turn: a catch-up asked for after it starts a pass of its own
        running = undefined;
      }
    });
    return running;
  };

  /** Whether the unit that is open has run its projections. elmdb asks again after they wrote, for what they wrote */
  let isDerived = false;
  /** How many units there were since the cursors were last looked after */
  let units = 0;
  engine.beforeCommit(null, (delta) => {
    if (isDerived) return;
    units += 1;
    let behind = units >= IDLE_COMMITS;
    if (behind) units = 0;
    /** What those that ran in this unit changed, for the ones after them */
    const derived = new Set<string>();
    for (const each of declared()) {
      const from = new Set(each.projection.from);
      const mine = [...new Set([...changedIn(delta, from), ...[...derived].filter((id) => from.has(typeOf(id)))])];
      if (mine.length === 0) continue;
      if (!isDerived) {
        isDerived = true;
        const done = () => void (isDerived = false);
        ears.afterCommit(done, done);
      }
      const { own } = progressOf(each.name);
      let isBehind = false;
      for (const id of ears.changedBy(() => void (isBehind = inWrite(engine, each, mine, own)))) derived.add(id);
      if (isBehind) behind = true;
      else ears.afterCommit(() => own.clear());
    }
    // Once the write has returned: a catch-up runs units of its own, and this is the write's
    if (behind) queueMicrotask(() => void catchUp());
  });
  return { catchUp };
}
