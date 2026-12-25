# Singleton-free test harness and Vitest `isolate: false`

Status: **open**, proposed 2026-11-23. It was to come with the [move to `@apackdev/state`](../archive/plans/apack-state.md), which
landed without it: a test's app is still bound in module state (`bindHost`, `startTestRuntime`). The backend itself has become one
value that is opened and let go as one (`startApp` in [`packages/server/src/runtime/index.ts`](../../packages/server/src/runtime/index.ts)),
and it binds the packs' code to itself through that same module state. The step before that, letting suites that are pure already
share their modules, was taken (#648) and taken back (`d03898ef1f`). A process for each file cost
7% more CPU in the SDK's suite and 16% in the harness's, and a file put on the wrong list failed by the order it ran in.
So what there is to save is in the suites that need the harness, and the readings below are from before the move: take them
again first.

## Why (measured cost)

Every Vitest suite runs with `isolate: true`, destroying and re-evaluating the JavaScript module graph for every spec file.
Measured when this was proposed, on a 10-core `npm run test:unit` run across 866 spec files (583 host pool + 283 pack pool):

- **Host pool (11 suites, 583 files):** 333s CPU in import and setup out of 497s total (~67% module-graph tax).
- **Pack pool (`@app/default-setup`, 283 files):** 508s CPU in import and setup against 467s of test execution —
  more CPU spent rebuilding module graphs than running assertions.

The root cause is **ambient mutable module state** in the test harness (`bindHost()`, `startTestRuntime()`, `unbindHost()`,
`testPacks`, `testRootEvents`). Because runtime state lives in module-level singletons, the only safe isolation boundary between
spec files is tearing down and re-importing the entire module graph.

## Core principle

Replace ambient mutable singletons with **explicitly scoped capability values and affine resource ownership
(`using` / `[Symbol.dispose]`)**.

When modules export only pure, immutable definitions (functions, schemas, state specs) and every test runtime is a
value whose lifetime is bound lexically to a `using` block, the module graph becomes immutable shared memory across
files. Workers load and transform it once instead of once per file.

Where pack-facing SDK helpers still require implicit runtime lookup during a call (e.g. `boundHost()`), scope that
lookup per-execution with Node's `AsyncLocalStorage` bound to the `using` handle rather than a module-level `let`.

## Today and after (code)

**Today** (an app bound in module state, reset before each test, forces `isolate: true`). A pack's `tests/setup.ts` has
the harness bind and reset it, and stop what a test started. The specs of the SDK and the host do so themselves
(`resetTestData()`), where forgetting one reset leaks across tests:

```ts
it('saves a memo', async () => {
  const app = await startApp({ systems: ['memos'] });

  await app.send('memos', { type: 'SAVE', text: 'hi' });
  await app.settle();
  // asserts against the one engine and the one bus the module holds
});
```

**After** (pure modules + `using`-scoped value, safe under `isolate: false` and `--shuffle`):

```ts
// Zero top-level side effects. Nothing is bound before the test, and nothing reset after it.
it('saves a memo', async () => {
  using app = createTestApp({ systems: ['memos'] });

  await app.tell('memos', { type: 'SAVE', text: 'hi' });
  expect(app.state('memos').data.count).toBe(1);
  // Scope exit deterministically disposes kernel, timers, views, listeners, and temp store
});
```

## Algorithmic breakdown

Let $F$ be the number of spec files (866), $W$ the Vitest worker count (10), $M$ the module-graph transform and
evaluation cost per file, and $T$ the test assertion work.

- **Today (`isolate: true`, ambient singletons):**
  $$\text{Total CPU} = O(F \cdot M) + O(T)$$
  Every file pays $M$ (~841s total import/setup CPU across the two pools) plus GC churn from discarding 866 dead
  module graphs.
- **After (`isolate: false`, pure modules + `using` runtime):**
  $$\text{Total CPU} = O(W \cdot M) + O(T)$$
  Module-graph evaluations drop by $\frac{F}{W}$ (**~28× fewer** in `default-setup`, **~58× fewer** in the host
  pool). Per-test isolation becomes an $O(1)$ plain JS object allocation (`createTestApp`), deterministically
  reclaimed at scope exit via `using`.

## Today and after, at every level

| Level | Today (an app bound in module state) | After (`using` + `isolate: false`) |
|---|---|---|
| **Modules** | Stateful singletons (`boundHost`, `testPacks`, `testRootEvents`) | Pure immutable definitions (functions, schemas, state specs) |
| **Test harness** | Global `startTestRuntime()` / `unbindHost()` + resets, the harness's or by hand | Value-scoped `using app = createTestApp(...)` (with `AsyncLocalStorage` where ambient lookup is needed) |
| **Test authoring** | A `setup.ts` for each suite, and in the SDK and the host hooks that reset | Zero teardown boilerplate; deterministic disposal on thrown assertions; `it.concurrent`-capable |
| **Vitest worker** | `isolate: true` — rebuilds module graph 866 times ($O(F \cdot M)$) | `isolate: false` — loads module graph once per worker ($O(W \cdot M)$), verified with `--shuffle` |
| **Suite performance** | ~155–220s wall (~841s CPU spent in import/setup alone) | Import/setup drops an order of magnitude; unit suite approaches pure assertion time; single-spec runs feel near-instant |
| **Cost per file** | An outlier is mostly a file whose imports are slow | Flatter; fewer slow-tail outliers |

## Order

1. **The harness.** Make `@apackdev/tools/testing` and `@apackdev/sdk/testing` hold an app as a value a `using` lets go, so that a
   feature's spec can share its modules with another's as it is.
2. **The suites.** Move the runtime's and the features' specs into a Vitest project with `isolate: false`, and leave those that
   change the process itself (`process.env`, a global prototype, a native handle) in one with `isolate: true`.

## Safety guardrails & acceptance

- **Two concurrent runtimes in one test:** A harness spec must construct two independent `using app = createTestApp(...)`
  instances in the same test case, mutate both, and verify zero cross-talk (proving no hidden module singleton).
- **Order-independence check:** Every `isolate: false` project must pass `vitest run --shuffle` across consecutive
  runs with identical results before shipping.
- **Explicit opt-out:** Specs that mutate `process.env`, `process.chdir`, global objects, or module mocks remain in
  an `isolate: true` project rather than adding fragile manual global restores.
