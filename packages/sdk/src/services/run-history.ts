import { _assertNoUnit, type Ears } from '../ears/index.ts';
import type { DataRules } from '../ears/row-rules.ts';
import { truncateResult } from '../utils/truncate-result.ts';
import { createLogger } from '../logger/logger.ts';

/** A run-history node's id: time-sortable, so a node's children and a flow's runs come back in the order they began */
export type RunNodeId = `RunNode-${string}`;

/** Where a run node is: running, finished, failed, or stopped by the user, a restart or the app closing first */
export type RunStatus = 'active' | 'completed' | 'failed' | 'stopped';

/** What every run node has, whatever it ran */
export interface RunNodeBase {
  id: RunNodeId;
  label: string;
  status: RunStatus;
  startedAt: number;
  completedAt?: number;
  /** The node this one ran under: absent on the run that nothing else started */
  parentId?: RunNodeId;
  /** That run, which the whole tree is pruned with */
  rootId: RunNodeId;
  /** What it was given, and what it answered, as recorded: bounded */
  input?: Record<string, unknown>;
  result?: unknown;
  /** Why it failed */
  error?: string;
}

/** A run of a flow, by itself or as a step of another's */
export interface FlowRunNode extends RunNodeBase {
  kind: 'flow';
  /** The flow, by the id that others know it by: a shipped one's is `<pack>/<id>` */
  flowId?: string;
  /** Which of its triggers fired */
  triggerId?: string;
  /** What happened, with what that carried as recorded: bounded. `isByHand` where it didn't, and a person ran it as if it had */
  event?: { name: string; payload?: unknown; isByHand?: boolean };
}

/** A step that a run took */
export interface StepRunNode extends RunNodeBase {
  kind: 'step';
  /** Which step of its flow, and of what type */
  stepId?: string;
  type?: string;
  /** What it last said of how far it is */
  progress?: string;
}

/**
 * One node of a run's record: a flow, or a step it took, told apart by `kind`. A run is a tree of them, linked by
 * `parentId`. It is an entity of the run history's own database (`services.runHistory`, the `runs` database), never one of
 * the app's data, and what it records is bounded for display: nothing runs on it.
 */
export type RunNode = FlowRunNode | StepRunNode;

type SetByHistory = 'id' | 'rootId' | 'status' | 'startedAt' | 'completedAt';
/** A node as it starts: the run history gives it its id, its root, `active` and its start time */
export type RunNodeStart = Omit<FlowRunNode, SetByHistory> | Omit<StepRunNode, SetByHistory>;

/** What a running node's record may take: its details. Its identity and place are fixed when it starts, and `finish` ends it */
export interface RunNodePatch {
  label?: string;
  input?: Record<string, unknown>;
  progress?: string;
  result?: unknown;
}

/** A node with its children, each with theirs: one node's whole subtree */
export type RunTree = RunNode & { children: RunTree[] };

/** How a list of nodes is paged: oldest first unless `reverse`, resuming after `cursor` */
export interface RunPage {
  limit?: number;
  cursor?: RunNodeId;
  reverse?: boolean;
}

/**
 * The run history: every flow run's tree of nodes, appended while it runs and kept after it ends. It is in a database of
 * its own on purpose: a run is a log, which stays when the step that caused it is undone. So no write here is part of a unit of
 * the app's data. One that is made while such a unit is open is refused (`WriteInsideUnitError`), and whoever records what
 * happens in a unit does it `afterCommit`.
 */
export interface RunHistory {
  /**
   * Records a node starting now, under a new id that sorts after every one before, and returns it as stored. One
   * whose parent isn't in the history is returned but not recorded, and logged: a tree has no orphans.
   */
  start(node: RunNodeStart): RunNode;
  /** Ends a node now, with what it answered or why it failed; one that ended before, or an id with no node, is ignored */
  finish(id: RunNodeId, status: Exclude<RunStatus, 'active'>, details?: { result?: unknown; error?: string }): void;
  /** Records a node's details: its label, attributes or result; an id with no node is ignored */
  update(id: RunNodeId, patch: RunNodePatch): void;
  get(id: RunNodeId): RunNode | undefined;
  /** A node's children, in the order they began */
  findChildren(id: RunNodeId, page?: RunPage): RunNode[];
  /** A node and every node under it, or undefined */
  tree(id: RunNodeId): RunTree | undefined;
  /** Runs, newest first: of the flow `flowId`, those another flow started included, or of all flows, without those */
  findRuns(options?: { flowId?: string; status?: RunStatus; limit?: number; cursor?: RunNodeId }): FlowRunNode[];
  /** Marks every node still `active` as `stopped`: what is left of runs that the app closing ended */
  stopActive(): void;
  /** Removes whole runs: every one that is not active and ended before `before`. Returns how many */
  prune(options: { before: number }): number;
  /** Runs a read of the history now, and again after a write that changes what it answers */
  watch: Ears['watch'];
}

const logger = createLogger('run-history');

/**
 * The values being written, made storable and bounded. Only those: a value stored earlier was bounded when it was
 * written, and bounding it again would wrap its marker in another. Storable is JSON's: what a run records is for
 * display, so a value JSON doesn't hold (`undefined`, a number that isn't finite) is left as JSON leaves it
 */
function bounded<T extends RunNodePatch & { event?: FlowRunNode['event'] }>(fields: T): T {
  const json = (value: unknown) => (value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as unknown));
  return json({
    ...fields,
    ...(fields.input !== undefined && { input: truncateResult(fields.input) as Record<string, unknown> }),
    ...(fields.event !== undefined && { event: { ...fields.event, payload: truncateResult(fields.event.payload) } }),
    ...(fields.result !== undefined && { result: truncateResult(fields.result) }),
  }) as T;
}

/**
 * @internal What the run history's database is held to: one entity, its nodes, found by each way the history looks them
 * up, which is a node's children, a run's nodes, by status and kind, and a flow's runs
 */
export const _RUN_HISTORY_RULES: DataRules = {
  entities: {
    RunNode: {
      fields: {
        kind: { type: 'enum', values: ['flow', 'step'] },
        label: { type: 'string' },
        status: { type: 'enum', values: ['active', 'completed', 'failed', 'stopped'] satisfies RunStatus[] },
        startedAt: { type: 'number' },
        completedAt: { type: 'number', optional: true },
        rootId: { type: 'string' },
        parentId: { type: 'string', optional: true },
        input: { type: 'any', optional: true },
        result: { type: 'any', optional: true, nullable: true },
        error: { type: 'string', optional: true },
        flowId: { type: 'string', optional: true },
        triggerId: { type: 'string', optional: true },
        event: { type: 'any', optional: true },
        stepId: { type: 'string', optional: true },
        type: { type: 'string', optional: true },
        progress: { type: 'string', optional: true },
      },
      indexes: ['parentId', 'rootId', 'status', ['kind', 'parentId'], 'flowId'],
    },
  },
  relations: {},
};

/** A clock for run node ids: base-36 time then a counter for those made in one millisecond, so ids sort as made */
function idClock(now: () => number): () => RunNodeId {
  let lastTime = 0;
  let sameTime = 0;
  return () => {
    const current = now();
    if (current > lastTime) {
      lastTime = current;
      sameTime = 0;
    } else sameTime++;
    return `RunNode-${lastTime.toString(36).padStart(9, '0')}${sameTime.toString(36).padStart(4, '0')}`;
  };
}

/**
 * The ids after `cursor` in id order (before it, read newest first), up to `limit`. Sorted here, since the order an
 * index answers in is the order ids were made in, which a clock set back between two runs of the app makes another
 */
function paged(ids: readonly RunNodeId[], { reverse = false, limit, cursor }: RunPage): RunNodeId[] {
  const sorted = [...ids].sort();
  const ordered = reverse ? sorted.reverse() : sorted;
  const after = cursor === undefined ? ordered : ordered.filter((id) => (reverse ? id < cursor : id > cursor));
  return limit === undefined ? [...after] : after.slice(0, limit);
}

/** @internal The run history in the data of its own database (`runs`): the host's on disk, a test's in a temporary directory */
export function _createRunHistory(runs: Ears): RunHistory {
  const newId = idClock(() => runs.now());
  const nodes = () => runs.query.of('RunNode');
  /** A row without what the data keeps of every row, which a node doesn't hold */
  const nodeOf = ({ entityType: _type, createdAt: _created, updatedAt: _updated, ...fields }: Record<string, unknown>): RunNode =>
    fields as unknown as RunNode;
  /** The nodes with these ids, in the order given */
  const rows = (ids: readonly RunNodeId[]): RunNode[] => runs.query.ids(ids).all().map(nodeOf);
  const idsWhere = (field: string, value: string) => nodes().where(field, value).ids() as RunNodeId[];
  /** One write, in a unit of its own and in none of the app's data */
  const write = (operation: keyof RunHistory, run: () => void) => {
    _assertNoUnit(`runHistory.${operation}`);
    runs.transact(run);
  };
  /** Changes a node that is still active */
  const change = (operation: keyof RunHistory, id: RunNodeId, fields: Record<string, unknown>) =>
    write(operation, () => {
      if (history.get(id)?.status === 'active') runs.update(id, fields);
    });

  const history: RunHistory = {
    start(fields) {
      const id = newId();
      const parent = fields.parentId === undefined ? undefined : history.get(fields.parentId);
      const started = bounded({ ...fields, id, rootId: parent?.rootId ?? id, status: 'active', startedAt: runs.now() } as RunNode);
      if (fields.parentId !== undefined && !parent) {
        logger.warn(`Dropped run node ${id}: its parent ${fields.parentId} isn't in the run history`);
      } else write('start', () => runs.create('RunNode', { ...started }));
      return started;
    },
    finish(id, status, details = {}) {
      change('finish', id, { ...bounded(details), status, completedAt: runs.now() });
    },
    update(id, patch) {
      change('update', id, { ...bounded(patch) });
    },
    get(id) {
      const row = runs.get(id);
      return row ? nodeOf(row) : undefined;
    },
    findChildren: (id, page = {}) => rows(paged(idsWhere('parentId', id), page)),
    tree(id) {
      const root = history.get(id);
      if (!root) return undefined;
      // The whole run at once, by the root that every node of it names
      const childrenOf = Map.groupBy(rows(idsWhere('rootId', root.rootId)), ({ parentId }) => parentId);
      const grow = (parent: RunNode): RunTree => ({ ...parent, children: (childrenOf.get(parent.id) ?? []).map(grow) });
      return grow(root);
    },
    findRuns: ({ flowId, status, limit, cursor } = {}) => {
      const found = flowId === undefined ? roots() : nodes().where('flowId', flowId);
      const ids = (status === undefined ? found : found.where('status', status)).ids() as RunNodeId[];
      return rows(paged(ids, { reverse: true, limit, cursor })) as FlowRunNode[];
    },
    stopActive() {
      const now = runs.now();
      write('stopActive', () => {
        for (const id of idsWhere('status', 'active')) runs.update(id, { status: 'stopped', completedAt: now });
      });
    },
    prune({ before }) {
      let removed = 0;
      write('prune', () => {
        for (const root of rows(roots().ids() as RunNodeId[])) {
          if (root.status === 'active' || (root.completedAt ?? root.startedAt) >= before) continue;
          for (const id of idsWhere('rootId', root.id)) runs.destroy(id);
          removed++;
        }
      });
      return removed;
    },
    watch: (...watching) => runs.watch(...watching),
  };
  /** The runs that nothing else started */
  const roots = () => nodes().where('kind', 'flow').where('parentId', { isNull: true });
  return history;
}
