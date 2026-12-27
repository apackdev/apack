// The invariant projections exist for: whoever writes what a projection derives from, in any order, killed part way,
// in bursts larger than a chunk, or replacing every row, what it derives ends up what deriving it afresh gives, once
// the app has caught up. Generated histories of real commits from a real second process, each from a seed a failure
// prints.
import { spawn, type ChildProcess } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { isEarsError } from '@elmdb/ears';
import type { AppEars, EARS } from '../../src/ears/index.ts';
// oxlint-disable-next-line apack/reserved -- what this tests
import { _installProjections } from '../../src/runtime/projections.ts';
import { _openTestDatabase, startTestRuntime, testPacks } from '../../src/testing/index.ts';

startTestRuntime();
afterEach(() => {
  testPacks.projections.length = 0;
});

const TASKS = Array.from({ length: 6 }, (_, i) => `Task-${i}`);

/** A small seeded generator, so a failing history can be run again from its seed */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { below: (n: number) => Math.floor(next() * n), pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]! };
}

/** How the other process may end after a step: killed after its commit, killed inside an open unit, or not at all */
const DEATHS = ['after', 'inside', false, false, false] as const;

type Op = { op: 'create' | 'set'; id: string; value: number } | { op: 'trash' | 'restore' | 'destroy'; id: string };
type Step =
  | { step: 'here'; op: Op }
  | { step: 'there'; op: Op; die: 'after' | 'inside' | false }
  | { step: 'burst'; count: number }
  | { step: 'reset' }
  | { step: 'catchUp' }
  | { step: 'version' }
  | { step: 'passWhileWriting'; op: Op; count: number };

function anOp(r: ReturnType<typeof random>): Op {
  const id = r.pick(TASKS);
  switch (r.below(5)) {
    case 0:
      return { op: 'create', id, value: r.below(10) };
    case 1:
      return { op: 'set', id, value: r.below(10) };
    case 2:
      return { op: 'trash', id };
    case 3:
      return { op: 'restore', id };
    default:
      return { op: 'destroy', id };
  }
}

function history(seed: number): Step[] {
  const r = random(seed);
  return Array.from({ length: 10 + r.below(20) }, (): Step => {
    // A reset or a new version derives everything again, which would hide what a catch-up got wrong: both are rare
    const roll = r.below(40);
    if (roll < 12) return { step: 'here', op: anOp(r) };
    if (roll < 27) return { step: 'there', op: anOp(r), die: r.pick(DEATHS) };
    if (roll < 30) return { step: 'burst', count: 501 + r.below(600) };
    if (roll < 31) return { step: 'reset' };
    if (roll < 37) return { step: 'catchUp' };
    // A full pass, chunk by chunk, while the other process writes and destroys between its chunks
    if (roll < 39) return { step: 'passWhileWriting', op: { op: 'destroy', id: r.pick(TASKS) }, count: 501 + r.below(600) };
    return { step: 'version' };
  });
}

/** Another process holding the database open: it does what it's sent, each its own commit, and answers */
function anotherProcess(path: string) {
  const child: ChildProcess = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { openEngine } from ${JSON.stringify(import.meta.resolve('@elmdb/ears/database'))};
    const engine = openEngine({ path: process.argv[1] });
    const at = { createdAt: 1, updatedAt: 1 };
    // Rows as the app writes them, by an engine that knows of no projection
    const run = ({ op, id, value }) => {
      if (op === 'create') engine.create('Task', { value, ...at }, id);
      else if (op === 'set') engine.patch(id, { value });
      else if (op === 'trash') engine.batch((batch) => batch.patch(id, { trashedAt: 1 }).trash(id));
      else if (op === 'restore') engine.batch((batch) => batch.restore(id).unset(id, ['trashedAt']));
      else engine.destroy(id);
    };
    let held = '';
    process.stdin.setEncoding('utf8').on('data', (chunk) => {
      held += chunk;
      for (let end; (end = held.indexOf('\\n')) >= 0; held = held.slice(end + 1)) {
        const { op, die, burst, reset } = JSON.parse(held.slice(0, end));
        let answer = 'done';
        try {
          if (reset) engine.admin.clear();
          else if (burst) engine.batch((batch) => { for (let i = 0; i < burst; i++) batch.create('Task', { value: i % 10, ...at }, 'Task-burst-' + Date.now() + '-' + i); });
          else if (die === 'inside') engine.transact(() => { run(op); process.kill(process.pid, 'SIGKILL'); });
          else run(op);
        } catch (error) {
          answer = error.code;
        }
        if (die) process.kill(process.pid, 'SIGKILL');
        process.stdout.write(answer + '\\n');
      }
    });
    process.stdout.write('ready\\n');
  `,
      path,
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  const heard: Array<(answer: string) => void> = [];
  let partial = '';
  child.stdout!.setEncoding('utf8').on('data', (chunk: string) => {
    const lines = (partial + chunk).split('\n');
    partial = lines.pop()!;
    for (const line of lines) heard.shift()?.(line);
  });
  const gone = new Promise<void>((resolve) => {
    child.once('close', () => resolve());
  });
  const answered = () =>
    Promise.race([
      new Promise<string>((resolve) => {
        heard.push(resolve);
      }),
      gone.then(() => {
        throw new Error('The other process ended by itself');
      }),
    ]);
  return {
    ready: answered(),
    async send(message: Record<string, unknown>) {
      const reply = message.die ? gone : answered();
      child.stdin!.write(`${JSON.stringify(message)}\n`);
      said.add((await reply) ?? 'killed');
    },
    async stop() {
      child.kill('SIGKILL');
      await gone;
    },
    gone: () => child.exitCode !== null || child.signalCode !== null,
  };
}

/** What the other process answered, over all histories: what each of its writes came to */
const said = new Set<string>();

/** A Mirror per live Task, holding its value: what the projection derives, and what deriving it afresh gives */
const mirrors = (ears: AppEars): Record<string, unknown> =>
  Object.fromEntries(
    ears.query
      .of('Mirror')
      .all(['of', 'value'])
      .map((row) => [row.of as string, row.value] as const)
      .sort(),
  );
const expected = (ears: AppEars): Record<string, unknown> =>
  Object.fromEntries(
    ears.query
      .of('Task')
      .all(['value'])
      .map((row) => [row.id as string, row.value] as const)
      .sort(),
  );

function mirroring(ears: AppEars) {
  const mirrorOf = (id: string) => `Mirror-${id.slice('Task-'.length)}` as EARS.EntityId;
  return {
    from: ['Task'],
    version: 1,
    apply(ids: readonly string[]) {
      for (const id of ids) {
        const task = ears.query.ids(id as EARS.EntityId).first(['value']);
        const mirror = mirrorOf(id);
        if (task) ears.upsert('Mirror', { id: mirror, of: id, value: task.value });
        else if (ears.get(mirror)) ears.destroy(mirror);
      }
    },
    reset() {
      for (const id of ears.query.of('Mirror', { includeTrashed: true }).ids()) ears.destroy(id);
    },
  };
}

/** Writes as the app does. A refused write is no commit: of a row that isn't there, or after a reset elsewhere any */
function writeHere(ears: AppEars, op: Op): void {
  const id = op.id as EARS.EntityId;
  try {
    if (op.op === 'create') ears.create('Task', { id, value: op.value });
    else if (op.op === 'set') ears.update(id, { value: op.value });
    else ears[op.op](id);
  } catch (error) {
    if (!isEarsError(error)) throw error;
  }
}

async function run(seed: number): Promise<void> {
  const { engine, ears, dispose } = _openTestDatabase({
    entityTypes: ['Task', 'Mirror'],
    rowRules: {
      Task: { fields: { value: { type: 'number' } } },
      Mirror: { fields: { of: { type: 'string' }, value: { type: 'number' } } },
    },
  });
  const { path } = engine.admin;
  const projection = mirroring(ears);
  testPacks.projections.length = 0;
  testPacks.projections.push({ name: 'test/converge/mirrors', projection });
  const runner = _installProjections({ engine, ears });
  let there = anotherProcess(path);
  const startOver = async () => {
    const epoch = engine.admin.replacedElsewhere();
    if (epoch !== undefined) engine.admin.adoptReplacement(epoch);
    await runner.catchUp();
  };
  try {
    await there.ready;
    for (const step of history(seed)) {
      if (step.step === 'here') {
        writeHere(ears, step.op);
      } else if (step.step === 'catchUp') {
        // The invariant holds whenever the app has caught up, not only at the end
        await startOver();
        expect(mirrors(ears), `seed ${seed}`).toEqual(expected(ears));
      } else if (step.step === 'version') {
        projection.version += 1;
      } else if (step.step === 'passWhileWriting') {
        projection.version += 1;
        const passing = runner.catchUp();
        await there.send({ burst: step.count });
        await there.send({ op: step.op, die: false });
        await passing;
        await startOver();
        expect(mirrors(ears), `seed ${seed}`).toEqual(expected(ears));
      } else {
        await there.send(
          step.step === 'there' ? { op: step.op, die: step.die } : step.step === 'burst' ? { burst: step.count } : { reset: true },
        );
        if (there.gone()) {
          there = anotherProcess(path);
          await there.ready;
        }
      }
    }
    await startOver();
    expect(mirrors(ears), `seed ${seed}`).toEqual(expected(ears));
  } finally {
    await there.stop();
    dispose();
  }
}

it('derives what deriving afresh gives, whatever another process did and however it ended', async () => {
  const first = Number(process.env.PROJECTIONS_SEED ?? 1);
  for (let seed = first; seed < first + 16; seed++) await run(seed);
  expect([...said], 'and it did write, and was killed').toEqual(expect.arrayContaining(['done', 'killed']));
});
