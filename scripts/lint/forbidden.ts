// The rules that a selector says whole. Each is a table: what no code may hold where the rule holds, and what to do in its
// place. Where a rule holds is said in `.oxlintrc.json`, and an exception where it is made: `-- <why>` after the directive.
import type { Rule } from 'eslint';
import { SHARED_INSTANCE_PACKAGES } from '@apackdev/host/build/shared-deps';

const forbids = (found: Readonly<Record<string, string>>): Rule.RuleModule => ({
  meta: { type: 'problem', schema: [] },
  create: (context) =>
    Object.fromEntries(
      Object.entries(found).map(([selector, message]) => [selector, (node: Rule.Node) => context.report({ node, message })]),
    ),
});

const IMPORT = ':matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)';
/** A pattern of `text` for a selector, where a `/` ends one */
const literally = (text: string) => text.replaceAll('/', '\\u002F');
const importOf = (name: string) => `${IMPORT}[source.value=/^${literally(name)}(\\u002F|$)/]`;

/** What is one module's to use, for everyone else to reach through it */
export const reserved = forbids({
  [importOf('elmdb')]: 'Only `@elmdb/ears/database` opens a database: go through it',
  [importOf('@apackdev/terminal-view')]:
    'A terminal is drawn through the attachment that `terminal-pool.ts` gives, so what draws it is behind one module',
  ':matches(ImportSpecifier[imported.name="_electron"], MemberExpression[property.name="_electron"])':
    'The fixture starts the app under test: a spec that needs one of its own asks `launchApp` (`@apackdev/testing`)',
  'MemberExpression[property.name="__e2eSystems"]':
    "A spec reaches the systems with `app.send` and `app.ask` (`@apackdev/testing`), which are this door's one caller",
  'MemberExpression[property.name="registerSchemesAsPrivileged"]':
    "Electron keeps the last call alone, so a second takes every other scheme's privileges away: add to `PRIVILEGED_SCHEMES`",
  'ImportSpecifier[imported.name="_installProjections"]':
    '`createHostRuntime` installs the projections: a second consumer would move the cursor they share',
  'TSAsExpression[expression.type="TSAsExpression"][expression.expression.name="repository"]':
    "An entity's repository is its package's: import it from there, not through a cast of the registry",
});

/** Which packages a process loads once, for what bundles packs and what loads them */
export const sharedPackages = forbids({
  [`:not(${IMPORT}, Property) > Literal[value=/^(${literally(SHARED_INSTANCE_PACKAGES.join('|'))})(\\u002F\\*?)?$/]`]:
    'There is one list of what a process loads once: `SHARED_INSTANCE_PACKAGES` (`@apackdev/host/build/shared-deps`)',
});

/** Which files the repository has */
export const repoFiles = forbids({
  'CallExpression > ArrayExpression > Literal[value="ls-files"]':
    "Ask `repoFiles()`: git's index still has a file that was deleted, and has none that is new",
});

/** Which environment the app runs in, and where its data is */
export const environment = forbids({
  'MemberExpression[object.object.name="process"][object.property.name="env"][property.name="APACK_ENV"]':
    '`resolveAppEnvironment` (`@apackdev/sdk/env`) says which environment the app runs in',
  ':matches(Literal[value=/Application\\sSupport/], TemplateElement[value.raw=/Application\\sSupport/])':
    '`resolveAppEnvironment` (`@apackdev/sdk/env`) says where the app keeps its data',
  'BinaryExpression[operator=/^[!=]==?$/]:has(MemberExpression[property.name="NODE_ENV"]):has(Literal[value="production"])':
    '`NODE_ENV` says how the code was built, not which app this is: `resolveAppEnvironment` (`@apackdev/sdk/env`) does',
});

/** On macOS the watches of a process share one stream, and opening or closing one loses what that had not delivered yet */
export const inputWatch = forbids({
  'CallExpression[callee.object.name="fs"][callee.property.name=/^watch(File)?$/]':
    'A build is told of every change only through `createInputSubscriptions`, which keeps the watches of all it reads open',
  'ImportDeclaration[source.value=/^(node:)?fs$/] > ImportSpecifier[imported.name=/^watch(File)?$/]':
    'A build is told of every change only through `createInputSubscriptions`, which keeps the watches of all it reads open',
});

/** The clock a test can move */
export const injectedClock = forbids({
  'MemberExpression[object.name="Date"][property.name="now"]': 'The engine says what time it is, so a test can too: `now()`',
  'CallExpression[callee.name=/^set(Timeout|Interval)$/]': 'Schedule on the `Clock` you are given, so a test can move it',
});

/** What takes a `timeout` that is CPU, what says the one bound of a Playwright suite, and what is handed data that has one */
const CPU = 'execFileWhileWorking|runCommand|runProcess|cpuBudget';
const SUITE = 'defineConfig|definePackE2EConfig';
const DATA = 'to(Strict)?Equal|toMatchObject|objectContaining|toHaveBeen\\w*CalledWith|toContainEqual|toHaveProperty|set';

/** Bounding work by the clock, which a busy machine reaches while the work goes on. Of a request nothing else can be read */
export const clock = forbids({
  [`CallExpression:not([callee.name=/^(${CPU}|${SUITE})$/]):not([callee.property.name=/^(${DATA})$/]) > ObjectExpression > Property[key.name="timeout"]:not([value.value=0]):not([value.callee.name="setTimeout"])`]:
    'A deadline on the clock fails work that a busy machine slows: `answerWhileWorking`, `execFileWhileWorking` or `workSignal` (`@apackdev/sdk/progress`)',
  'CallExpression[callee.object.name="AbortSignal"][callee.property.name="timeout"]:not(CallExpression[callee.name="fetch"] *)':
    'A deadline on the clock fails work that a busy machine slows: `workSignal` (`@apackdev/sdk/progress`)',
  'CallExpression[callee.object.name=/^(vi|expect)$/][callee.property.name=/^(waitFor|waitUntil|poll)$/][arguments.1]:not([arguments.1.type=/ObjectExpression|TemplateLiteral/]):not([arguments.1.raw=/^[\'"0]/])':
    'The progress guard ends a test that stalls, and the suite says how long a wait of Playwright may be: drop the timeout',
});

/** A promise that holds a timer and nothing else, as an expression or as its only statement */
const EXECUTOR = 'NewExpression[callee.name="Promise"] > ArrowFunctionExpression';
const SLEEPS = `${EXECUTOR}, ${EXECUTOR} > BlockStatement[body.length=1] > ExpressionStatement`;
const SLEEP = 'Await the thing itself, or poll for it with `settles` (`@apackdev/sdk/testing`): a sleep is a guess at how long it takes';

/** What a test waits for */
export const testWaits = forbids({
  'CallExpression[callee.name=/^(before|after)(All|Each)$/][arguments.1]':
    'vitest measures it on the clock: the progress guard ends a hook that stalls',
  ':matches(CallExpression[callee.name=/^(it|test|describe)$/], CallExpression[callee.object.name=/^(it|test|describe)$/], CallExpression[callee.callee.object.name=/^(it|test|describe)$/])[arguments.2]:not([arguments.2.type=/Function|Object/])':
    'vitest measures it on the clock: the progress guard ends a test that stalls. One that works for long says `meta: cpuBudget(ms)`',
  [`:matches(${SLEEPS}) > CallExpression[callee.name="setTimeout"]:not([arguments.1.value=0])`]: SLEEP,
  'ImportDeclaration[source.value="node:timers/promises"]': SLEEP,
  'ImportDeclaration[source.value=/child_process$/] > ImportSpecifier[imported.name=/Sync$/]':
    'A synchronous process blocks the worker, so nothing can tell that it hangs: `execFileWhileWorking` (`@apackdev/sdk/progress`)',
  'CallExpression[callee.name="promisify"][arguments.0.name=/^exec(File)?$/]':
    'Its `timeout` is on the clock: `execFileWhileWorking` (`@apackdev/sdk/progress`)',
});
