// What a file asks of the clock, read from its syntax tree: the timeouts it gives vitest's own, the bare waits it takes,
// and the deadlines it sets on other work.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

/** The vitest callables that take a trailing timeout */
const RUNNERS = new Set(['it', 'test', 'describe', 'beforeAll', 'beforeEach', 'afterAll', 'afterEach']);
/** A hook takes `(fn, timeout)`; everything else takes `(name, fn, timeout)` */
const HOOKS = new Set(['beforeAll', 'beforeEach', 'afterAll', 'afterEach']);

/**
 * Where one spec file gives a test or a hook a timeout that vitest measures on the clock, by line: a trailing argument,
 * or `timeout` in a test's options. `meta: cpuBudget(ms)` is CPU, and none of these.
 *
 * The callable is the leftmost identifier, so `it.only`, `it.skipIf(x)(…)` and `it.each(table)(…)` are all read as `it`.
 */
export function clockedTests(absFile: string): number[] {
  const source = ts.createSourceFile(absFile, fs.readFileSync(absFile, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      let head: ts.Node = node.expression;
      while (ts.isPropertyAccessExpression(head) || ts.isCallExpression(head)) head = head.expression;
      if (ts.isIdentifier(head) && RUNNERS.has(head.text)) {
        const isHook = HOOKS.has(head.text);
        const trailing = node.arguments[isHook ? 1 : 2];
        const options = isHook ? undefined : node.arguments[1];
        const isFunction = trailing && (ts.isArrowFunction(trailing) || ts.isFunctionExpression(trailing));
        if (trailing && !isFunction && !ts.isObjectLiteralExpression(trailing)) found.push(lineOf(source, trailing));
        if (options && timeoutIn(options)) found.push(lineOf(source, options));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const lineOf = (source: ts.SourceFile, node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/**
 * A promise that resolves after a delay — a spec asserting on a duration rather than on the thing it waits for.
 *
 * A sleep puts a guess about how long something takes into every passing run, and when the guess is short the
 * failure reads exactly like the bug it was meant to catch. `@apackdev/sdk/testing/waiting` is the alternative,
 * and its header has the rule: a wait is driven by the thing it waits for and names what never happened — an
 * event where there is one, a poll where there is none.
 */
export interface BareWait {
  readonly file: string;
  /** The named thing it sits in — a helper, or the test — so the exceptions list does not churn with line numbers */
  readonly name: string;
  readonly line: number;
}

/** How a bare wait is named in the exceptions lists, and in anything a person has to read */
export const bareWaitKey = (wait: Pick<BareWait, 'file' | 'name'>): string => `${wait.file} > ${wait.name}`;

/** Whether `fn` is how a promise's own `resolve` gets called — the identifier itself, or something calling it */
function settles(fn: ts.Node, resolve: string): boolean {
  if (ts.isIdentifier(fn)) return fn.text === resolve;
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return false;
  let calls = false;
  const look = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === resolve) calls = true;
    ts.forEachChild(node, look);
  };
  look(fn);
  return calls;
}

/**
 * Every bare wait in one spec file.
 *
 * **Why it reads the tree and what that buys.** A third of this repo's textual matches for a delayed
 * `setTimeout` are inside string literals — subprocess bodies, an `actionFn`, a script the CLI runs — and a
 * text scan would report every one. The tree knows a string from code.
 *
 * **A deadline is not a wait, and the difference is which function the timer calls.** `setTimeout(resolve, ms)`
 * sleeps; `setTimeout(() => reject(…), ms)` is a kill deadline, which is the thing being promoted here, so only
 * a timer that reaches the promise's own `resolve` counts. A literal `0` does not count either: it yields a turn
 * and claims nothing about duration, so it cannot be wrong because the machine was slow.
 */
export function bareWaits(absFile: string, repoRoot: string): BareWait[] {
  const source = ts.createSourceFile(absFile, fs.readFileSync(absFile, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: BareWait[] = [];
  /** The named things enclosing the node being visited, so a finding is named rather than numbered */
  const enclosing: string[] = [];

  const sleepsIn = (executor: ts.Node, resolve: string): ts.Node | undefined => {
    let timer: ts.Node | undefined;
    const look = (node: ts.Node): void => {
      if (timer) return;
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'setTimeout') {
        const [fn, delay] = node.arguments;
        const isTurn = delay !== undefined && ts.isNumericLiteral(delay) && Number(delay.text) === 0;
        if (fn && !isTurn && settles(fn, resolve)) timer = node;
      }
      ts.forEachChild(node, look);
    };
    look(executor);
    return timer;
  };

  const visit = (node: ts.Node): void => {
    // A declaration's name, or a test's, so the key is stable across edits; a line number is the last resort
    const named =
      (ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) && node.name && ts.isIdentifier(node.name)
        ? node.name.text
        : ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])
          ? node.arguments[0].text
          : undefined;
    if (named !== undefined) enclosing.push(named);

    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Promise') {
      const executor = node.arguments?.[0];
      const resolve = executor && (ts.isArrowFunction(executor) || ts.isFunctionExpression(executor)) ? executor.parameters[0] : undefined;
      if (executor && resolve && ts.isIdentifier(resolve.name)) {
        const timer = sleepsIn(executor, resolve.name.text);
        if (timer) {
          found.push({
            file: path.relative(repoRoot, absFile),
            name: enclosing.at(-1) ?? `line ${source.getLineAndCharacterOfPosition(timer.getStart(source)).line + 1}`,
            line: source.getLineAndCharacterOfPosition(timer.getStart(source)).line + 1,
          });
        }
      }
    }

    ts.forEachChild(node, visit);
    if (named !== undefined) enclosing.pop();
  };
  visit(source);
  return found;
}

/**
 * A deadline measured on the clock, for work whose duration depends on how busy the machine is.
 *
 * A busy machine reaches such a deadline while the work is still making progress, and the failure reads like a
 * hang. What bounds work instead is its progress (`@apackdev/sdk/progress`: a stall window over the
 * CPU a process tree spends, a CPU ceiling) or, in a spec, the vitest progress guard around the whole test.
 *
 * Five shapes, each a position in a call that the tree can name:
 * - a `timeout` option handed to a method (`vi.waitFor(fn, { timeout })`, `expect.poll`, Playwright's waits and
 *   assertions, `toPass`), and a bare number as `vi.waitFor` / `expect.poll`'s second argument;
 * - a `timeout` option on a `child_process` call, including one made through `promisify(execFile)`. The `timeout`
 *   `execFileWhileWorking` takes is CPU, so it is not one;
 * - `AbortSignal.timeout(ms)` and `_byDeadline(...)`;
 * - Playwright's `test.setTimeout(ms)`;
 * - `page.waitForTimeout(ms)`, a sleep under another name.
 *
 * A `timeout` of `0` turns a clock off rather than setting one, and a test runner's own timeout (`it(…, ms)`) is
 * `clockedTests`' subject, so neither counts here. Not seen: a `setTimeout` that rejects or kills, which is
 * the same deadline written by hand and indistinguishable by syntax from a debounce or a grace period.
 */
export interface Clock {
  readonly file: string;
  readonly line: number;
  /** What was called, as written: `vi.waitFor`, `execFileSync`, `AbortSignal.timeout` */
  readonly what: string;
}

const CHILD_PROCESS = new Set(['node:child_process', 'child_process']);
const WAITERS = new Set(['vi.waitFor', 'expect.poll']);
/** Matchers whose argument is the value expected, so a `timeout` in it is data rather than an option */
const DATA_MATCHERS = new Set([
  'toEqual',
  'toStrictEqual',
  'toMatchObject',
  'objectContaining',
  'toHaveBeenCalledWith',
  'toHaveBeenLastCalledWith',
  'toHaveBeenNthCalledWith',
  'toContainEqual',
  'toHaveProperty',
]);

const isZero = (node: ts.Node): boolean => ts.isNumericLiteral(node) && Number(node.text) === 0;

/** The `timeout` an options object sets, unless it sets none or turns the clock off with `0` */
function timeoutIn(node: ts.Node | undefined): boolean {
  if (node === undefined || !ts.isObjectLiteralExpression(node)) return false;
  return node.properties.some((property) => {
    if (ts.isShorthandPropertyAssignment(property)) return property.name.text === 'timeout';
    // A timer's handle stored under the name is the hand-written kind, which this does not claim to see
    const handle = (value: ts.Expression) => ts.isCallExpression(value) && dotted(value.expression) === 'setTimeout';
    return (
      ts.isPropertyAssignment(property)
      && ts.isIdentifier(property.name)
      && property.name.text === 'timeout'
      && !isZero(property.initializer)
      && !handle(property.initializer)
    );
  });
}

/** `a.b.c` for a callee made of names, `undefined` for anything computed */
function dotted(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    const left = dotted(node.expression);
    return left === undefined ? undefined : `${left}.${node.name.text}`;
  }
  return undefined;
}

/** Every clocked deadline in one file */
export function clockedDeadlines(absFile: string, repoRoot: string): Clock[] {
  const source = ts.createSourceFile(absFile, fs.readFileSync(absFile, 'utf8'), ts.ScriptTarget.Latest, true);
  // What reaches `child_process`: its bindings, its namespaces, and the consts bound to `promisify(<one of them>)`
  const spawners = new Set<string>();
  const namespaces = new Set<string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement)
      || !ts.isStringLiteral(statement.moduleSpecifier)
      || !CHILD_PROCESS.has(statement.moduleSpecifier.text)
    )
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) for (const element of bindings.elements) spawners.add(element.name.text);
    if (bindings !== undefined && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (statement.importClause?.name !== undefined) namespaces.add(statement.importClause.name.text);
  }
  const promisified = (node: ts.Node): boolean =>
    ts.isCallExpression(node)
    && dotted(node.expression)?.split('.').at(-1) === 'promisify'
    && node.arguments.length === 1
    && ts.isIdentifier(node.arguments[0]!)
    && spawners.has(node.arguments[0].text);
  const spawns = (callee: ts.Expression): boolean => {
    if (ts.isIdentifier(callee)) return spawners.has(callee.text);
    if (promisified(callee)) return true;
    return ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && namespaces.has(callee.expression.text);
  };

  const found: Clock[] = [];
  const record = (at: ts.Node, what: string) =>
    found.push({
      file: path.relative(repoRoot, absFile),
      line: source.getLineAndCharacterOfPosition(at.getStart(source)).line + 1,
      what,
    });
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined && promisified(node.initializer)) {
      spawners.add(node.name.text);
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = dotted(callee) ?? (promisified(callee) ? 'promisify' : undefined);
      let head: ts.Node = callee;
      while (ts.isPropertyAccessExpression(head) || ts.isCallExpression(head)) head = head.expression;
      const runner = ts.isIdentifier(head) && RUNNERS.has(head.text);
      const method = ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
      if (spawns(callee)) {
        if (node.arguments.some(timeoutIn)) record(node, name ?? 'child_process');
      } else if (name === 'AbortSignal.timeout' || name === '_byDeadline' || name === 'test.setTimeout' || method === 'waitForTimeout') {
        record(node, name ?? method!);
      } else if (
        name !== undefined
        && WAITERS.has(name)
        && node.arguments[1] !== undefined
        && !ts.isObjectLiteralExpression(node.arguments[1])
        && !isZero(node.arguments[1])
      ) {
        record(node, name);
      } else if (method !== undefined && !runner && !DATA_MATCHERS.has(method) && node.arguments.some(timeoutIn)) {
        record(node, name ?? method);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export function specFilesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? specFilesUnder(full) : entry.name.endsWith('.spec.ts') ? [full] : [];
  });
}
