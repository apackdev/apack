// What a pack's code is held to, whoever asks: a build applies it, `apack pack validate` reports it, and `apack pack test`
// applies it to the tests. A pack may leave the conventions among them out, by `checks.allow`.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { ALLOWABLE_PACK_CHECKS, PACK_FILE, PackChecksSchema, _namingRefusedValue } from '@apackdev/pack-format';
import { isDefinedPack, readPackText } from '@apackdev/pack-build';
import { ownModuleFindings } from '@apackdev/host/build/own-module-specifiers';
import { readSubpathImports } from '@apackdev/host/build/subpath-imports';
import { moduleOf, readSource, sourceFiles, type SourceView } from './pack-sources.ts';
import { contractLeafFindings, crossFeatureFindings } from './pack-features.ts';
import { configsNamingSourceCondition, packResolvesSource } from './pack-resolution.ts';

/** Where a file sits in the pack */
export interface PackPlace {
  /** The pack root */
  readonly packDir: string;
  /** The file from the pack root, `/`-separated */
  readonly packRelative: string;
  /** The file from the pack's `src` or `tests`, `/`-separated */
  readonly inRoot: string;
  /** Codegen wrote it */
  readonly generated: boolean;
  /** The pack's `package.json` `imports` */
  readonly imports: Record<string, string>;
}

/** One finding, with the characters of the file it is about, by which two rules that are right about one import are known to be */
export interface PackFinding {
  readonly line: number;
  readonly what: string;
  /** What it is about, where `what` words it and doesn't name it */
  readonly subject?: string;
  readonly start: number;
  readonly end: number;
}

/** A finding about the pack. `at` is the place in the pack it is about, if it is about one, and `from` a second one it speaks of */
export interface PackWideFinding {
  readonly what: string;
  readonly at?: { readonly file: string; readonly line?: number };
  readonly from?: string;
  readonly subject?: string;
}

/** A finding about the pack as a line */
function formatPackWide({ what, at, from }: PackWideFinding): string {
  const place = at === undefined ? '' : `${at.file}${at.line === undefined ? '' : `:${at.line}`}: `;
  return `${place}${what}${from === undefined ? '' : ` (reached from ${from})`}`;
}

export interface PackRule {
  /** Its name, which `checks.allow` takes */
  readonly key: string;
  /** What is said when it finds something */
  readonly rule: string;
  /** Whether a pack may leave it out: only where breaking it has no effect at runtime */
  readonly switchable: boolean;
  /** What it finds in a file */
  check?(view: SourceView, at: PackPlace): PackFinding[];
  /** What it finds in the pack, for a rule that is about more than one file's text */
  checkPack?(packDir: string): PackWideFinding[];
}

/** Ref-taking sends a pack gets as name-taking ones from `#generated/events`, whichever module exports them */
const EVENT_SENDS = ['untypedBroadcast', 'untypedTell', '_sendToLocalSurface'];

/** A pack's backend: where `createLogger` replaces `console`, by the layout every pack has */
const BACKEND_PATH = /^(features\/[^/]+\/be\/|features\/hooks\.ts$|migrations\/|extensions\/)/;
const FRONTEND_OR_TEST_PATH =
  /\.vue$|(^|\/)(fe|register-fe)\.ts$|^extensions\/(tiptap|artifacts\/viewers|blocks\/[^/]+)\/|(^|\/)__tests__\/|\.(spec|test)\.ts$/;

/** The names one node imports from an `@apackdev` package, by their imported rather than local name */
function importedFrom(node: ts.Node): { module: string; names: string[] } | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    const module = moduleOf(node);
    if (module === undefined) return undefined;
    const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
    if (!bindings || ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) return { module, names: [] };
    return { module, names: bindings.elements.map((el) => (el.propertyName ?? el.name).text) };
  }
  // `const { _x } = await import('@apackdev/…')`
  if (ts.isVariableDeclaration(node) && node.initializer && ts.isObjectBindingPattern(node.name)) {
    const call = ts.isAwaitExpression(node.initializer) ? node.initializer.expression : node.initializer;
    const module = moduleOf(call);
    if (module === undefined) return undefined;
    return { module, names: node.name.elements.map((el) => (el.propertyName ?? el.name).getText()) };
  }
  return undefined;
}

/** What a pack can reach the window's storage off, so `window.localStorage` is not a way around the rule */
const WINDOW_GLOBALS: ReadonlySet<string> = new Set(['window', 'globalThis', 'self']);

/** The engine's repository registry, `repository` or `….repository`, through parentheses */
const isRepository = (node: ts.Expression): boolean => {
  const inner = ts.isParenthesizedExpression(node) ? node.expression : node;
  return (
    (ts.isIdentifier(inner) && inner.text === 'repository') || (ts.isPropertyAccessExpression(inner) && inner.name.text === 'repository')
  );
};

/** `repository as unknown as X`: reading repositories through a type the registering package doesn't declare */
const repositoryCast = (node: ts.Node): string[] | undefined => {
  if (!ts.isAsExpression(node)) return;
  const inner = ts.isParenthesizedExpression(node.expression) ? node.expression.expression : node.expression;
  if (!ts.isAsExpression(inner) || inner.type.kind !== ts.SyntaxKind.UnknownKeyword || !isRepository(inner.expression)) return;
  return [node.getText()];
};

/**
 * Every rule, the first to be right about a place first: the others say nothing about it (`packRuleProblems`). What stops a
 * pack from loading comes before what an app's update breaks, and that before a convention. Where one repair makes another
 * needless it comes first: an import of another feature's frontend goes, so its missing extension is not worth a word.
 */
const RULE_LIST = [
  {
    key: 'source-resolution',
    rule:
      "A pack compiles against the @apackdev packages' published dist, the one layout a pack author has, so "
      + "neither its tsconfig nor its Vitest config may resolve a checkout's source: esbuild and Vite's pack "
      + 'bundler ignore the @apackdev/source condition, so a pack that declares it typechecks and tests against '
      + 'source while both its bundles are built from dist',
    checkPack(packDir) {
      const { resolved, unreadable } = packResolvesSource(packDir);
      return [
        // A pack whose config can't be read was not checked, and is told so
        ...(unreadable === undefined ? [] : [{ what: unreadable }]),
        ...resolved.map(({ specifier, resolved: file }) => ({ what: `${specifier} -> ${file}` })),
        ...configsNamingSourceCondition(packDir),
      ];
    },
  },
  {
    key: 'contract-leaves',
    rule:
      'A contract leaf is a leaf: no ./state or ./system, no other feature, and nothing generated but types '
      + "and ears — codegen reads a surface's and a system's contract without resolving its actor, and an import "
      + 'that reaches one restores the cycle',
    checkPack: contractLeafFindings,
  },
  {
    key: 'host-imports',
    rule:
      "A pack doesn't import private apack host or tooling packages (@apackdev/host, @apackdev/pack-format, "
      + '@apackdev/pack-build), which are not installed for a pack; use @apackdev/sdk',
    check(view, place) {
      const pattern = place.packRelative.startsWith('src/')
        ? /^@apackdev\/(?:host|pack-format|pack-build)(\/|$)/
        : /^@apackdev\/host(\/|$)/;
      return view.specifiers
        .filter(({ text }) => pattern.test(text))
        .map(({ text, line, start, end }) => ({ line, what: text, start, end }));
    },
  },
  {
    key: 'elmdb-imports',
    rule:
      'A pack reaches its data through the engine the app binds: neither elmdb nor @elmdb/ears/database is '
      + 'provided to a pack, so importing one fails at load',
    check(view, _place) {
      return view.specifiers
        .filter(({ text }) => /^elmdb(\/|$)/.test(text) || /^@elmdb\/ears\/database(\/|$)/.test(text))
        .map(({ text, line, start, end }) => ({ line, what: text, start, end }));
    },
  },
  {
    key: 'ears-imports',
    rule:
      'A pack names EARS through its SDK, @apackdev/sdk/ears, which re-exports all of it: @elmdb/ears is the '
      + "SDK's dependency rather than the pack's, which an install need not put where the pack resolves it, and the app "
      + 'loads the one copy its SDK brings',
    check(view, _place) {
      // `@elmdb/ears/database` is elmdb-imports': nothing re-exports it, so this rule's fix doesn't apply
      return view.specifiers
        .filter(({ text }) => /^@elmdb\/ears(\/|$)/.test(text) && !/^@elmdb\/ears\/database(\/|$)/.test(text))
        .map(({ text, line, start, end }) => ({ line, what: text, start, end }));
    },
  },
  {
    key: 'cross-feature-imports',
    rule:
      "A feature's frontend is its own: what it offers other features is its surface's contract, read through "
      + '#generated/fe and #generated/events, never a module of its own',
    check: crossFeatureFindings,
  },
  {
    key: 'own-modules',
    rule:
      'A pack names its own modules by the file that is there, extension and all: no runtime resolves an '
      + 'extensionless specifier in ESM, so one works only while a build guesses the suffix and this one does not — '
      + 'and the .js a pack would otherwise name is a file it never emits, since it ships one bundle',
    check(view, place) {
      const found = view.specifiers.map(({ text, ...at }) => ({ file: place.packRelative, specifier: text, ...at }));
      return ownModuleFindings(place.packDir, found).map(({ specifier, named, line, start, end }) => ({
        line,
        what: `'${specifier}' names no file — write '${named}'`,
        subject: specifier,
        start,
        end,
      }));
    },
  },
  {
    key: 'pack-own-aliases',
    rule:
      'A pack names its own modules with # subpath imports from its package.json (#generated/x, '
      + '#features/x): a @/ path is a TypeScript-only mapping and no runtime reads it',
    check(view, _place) {
      return view.specifiers
        .filter(({ text }) => text.startsWith('@/'))
        .map(({ text, line, start, end }) => ({ line, what: text, start, end }));
    },
  },
  {
    key: 'internal-package-imports',
    rule:
      "A pack imports only the @apackdev packages' public API: an export named `_x` is @internal, the app's "
      + 'alone, and an app update is free to rename it',
    check(view, place) {
      if (place.generated || !view.code.includes('@apackdev/')) return [];
      return view.visit((node) => {
        const imported = importedFrom(node);
        if (!imported?.module.startsWith('@apackdev/')) return undefined;
        return imported.names.filter((name) => name.startsWith('_')).map((name) => `${name} from ${imported.module}`);
      });
    },
  },
  {
    key: 'untyped-sends',
    rule: 'Pack code uses the typed facades: broadcast, sendToSurface and tell from #generated/events',
    check(view, place) {
      if (place.generated) return [];
      return view.visit((node) => {
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return undefined;
        const imported = importedFrom(node);
        if (!imported?.module.startsWith('@apackdev/')) return undefined;
        const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
        if (!bindings || ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) {
          // `import * as x from`, `export * from`, `export * as x from` (a default import has no bindings)
          const namespace = bindings !== undefined || ts.isExportDeclaration(node);
          return namespace && imported.module === '@apackdev/sdk/events' ? ['* from @apackdev/sdk/events (import the names)'] : undefined;
        }
        return imported.names.filter((name) => EVENT_SENDS.includes(name)).map((name) => `${name} from ${imported.module}`);
      });
    },
  },
  {
    key: 'raw-transport',
    rule:
      'Pack code tells and asks with broadcast, sendToSurface, tell and ask from #generated/events, and hears of '
      + 'connections with onConnected and onConnectionEnded from @apackdev/sdk/events',
    check(view, _place) {
      return view.visit((node) => {
        const module = moduleOf(node);
        if (module && (/^@apackdev\/sdk\/rpc(\/|$)/.test(module) || /^@apackdev\/link(\/|$)/.test(module))) return [module];
        if (ts.isIdentifier(node) && node.text === '_rootEvents') return ['_rootEvents'];
        if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'backendPort') return undefined;
        const holder = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
        return ts.isIdentifier(holder) && holder.text === 'electronAPI' ? ['electronAPI.backendPort'] : undefined;
      });
    },
  },
  {
    key: 'backend-console',
    rule: 'Pack backend code logs with createLogger from @apackdev/sdk/logger',
    check(view, place) {
      if (!BACKEND_PATH.test(place.inRoot) || FRONTEND_OR_TEST_PATH.test(place.inRoot)) return [];
      return view.visit((node) => {
        if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'console') {
          return [`console.${node.name.text}`];
        }
        return undefined;
      });
    },
  },
  {
    key: 'window-storage',
    rule:
      'A surface reaches its own window storage through surfaceStorage from '
      + "@apackdev/sdk/fe, whose prefix is the surface's ref. `localStorage` and `sessionStorage` are one flat "
      + 'namespace per window, so a hand-written key is a name two packs can pick, and one a rename cannot '
      + 'reach: the key outlives whatever vocabulary its author typed, because changing it orphans the data',
    check(view, place) {
      // A test of what a surface stored reads the storage itself
      if (place.packRelative.startsWith('tests/')) return [];
      return view.visit((node) => {
        if (!ts.isIdentifier(node) || (node.text !== 'localStorage' && node.text !== 'sessionStorage')) return undefined;
        const parent = node.parent;
        // `io.localStorage` and `{ localStorage: fake }` name a field of somebody's own, and `window.localStorage` the window's
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
          return ts.isIdentifier(parent.expression) && WINDOW_GLOBALS.has(parent.expression.text) ? [node.text] : undefined;
        }
        if (ts.isPropertyAssignment(parent) && parent.name === node) return undefined;
        return [node.text];
      });
    },
  },
  {
    key: 'repository-casts',
    rule:
      "Read repositories through their owner's exports — a pack through `repository` from "
      + "#generated/repository, which types its own and its dependencies' — never through a cast of the engine's "
      + 'registry',
    check(view, place) {
      // The generated facade is this cast
      if (place.generated) return [];
      return view.visit(repositoryCast);
    },
  },
] as const satisfies readonly Omit<PackRule, 'switchable'>[];

/** Every rule's name */
export type PackRuleKey = (typeof RULE_LIST)[number]['key'];

const SWITCHABLE: readonly PackRuleKey[] = ALLOWABLE_PACK_CHECKS;
export const PACK_RULES: readonly (PackRule & { readonly key: PackRuleKey })[] = RULE_LIST.map((rule) => ({
  ...rule,
  switchable: SWITCHABLE.includes(rule.key),
}));

/** Every source file under `within`, folders of the pack, with where it sits */
function packPlaces(packDir: string, within: readonly string[]): { view: SourceView; place: PackPlace }[] {
  const imports = readSubpathImports(packDir);
  const folders = within.map((folder) => path.join(packDir, folder)).filter((folder) => fs.existsSync(folder));
  return folders.flatMap((folder) =>
    [...sourceFiles(folder)].map((file) => {
      const packRelative = path.relative(packDir, file).split(path.sep).join('/');
      const inRoot = packRelative.slice(packRelative.indexOf('/') + 1);
      const generated = packRelative.split('/').includes('__generated__');
      return { view: readSource(file), place: { packDir, packRelative, inRoot, generated, imports } };
    }),
  );
}

/**
 * Every rule's findings over the pack, by its key, without the rules the pack allows itself.
 *
 * One message for one offence. `import { _rootEvents } from '@apackdev/host/bus'` breaks three rules, and its author has one
 * line to delete: the first rule that finds something at a place takes it (`RULE_LIST`). A place is characters and not a
 * line, since two offences may share one.
 */
export function packRuleProblems(packDir: string, dirs: readonly string[] = ['src']): Map<PackRuleKey, string[]> {
  // Source-only callers need no manifest; owned packs use the same checks schema as full validation.
  const manifestFile = path.join(packDir, 'apack.json');
  const checks: unknown = isDefinedPack(packDir)
    ? readPackText(packDir).checks
    : fs.existsSync(manifestFile)
      ? (JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as { checks?: unknown }).checks
      : undefined;
  const result = PackChecksSchema.safeParse(checks === undefined ? {} : checks, { error: _namingRefusedValue });
  if (!result.success)
    throw new Error(
      result.error.issues
        .map((issue) => `${declaringFile(packDir)} checks${issue.path.length ? '.' + issue.path.join('.') : ''}: ${issue.message}`)
        .join('\n'),
    );
  const allowed = new Set<PackRuleKey>(result.data.allow ?? []);
  const rules = PACK_RULES.filter((rule) => !allowed.has(rule.key));
  const problems = new Map<PackRuleKey, string[]>();
  /** What the rules about the pack found, by file, line and subject: they have no characters to compare */
  const claimedWide = new Set<string>();
  const site = (file: string, line: number, subject: string) => `${file}\u0000${line}\u0000${subject}`;
  for (const rule of rules) {
    const found = rule.checkPack?.(packDir) ?? [];
    for (const finding of found) {
      if (finding.at?.line !== undefined) claimedWide.add(site(finding.at.file, finding.at.line, finding.subject ?? finding.what));
    }
    const lines = found.map((finding) => formatPackWide(finding));
    if (lines.length > 0) problems.set(rule.key, [...(problems.get(rule.key) ?? []), ...lines]);
  }
  for (const { view, place } of packPlaces(packDir, dirs)) {
    const claimed: { start: number; end: number }[] = [];
    for (const rule of rules) {
      const kept = (rule.check?.(view, place) ?? []).filter((finding) => {
        if (claimedWide.has(site(place.packRelative, finding.line, finding.subject ?? finding.what))) {
          claimed.push({ start: finding.start, end: finding.end });
          return false;
        }
        // One rule reports a specifier and another the whole import around it, so what counts is whether they overlap
        if (claimed.some(({ start, end }) => finding.start < end && start < finding.end)) return false;
        claimed.push({ start: finding.start, end: finding.end });
        return true;
      });
      if (kept.length > 0) {
        problems.set(rule.key, [
          ...(problems.get(rule.key) ?? []),
          ...kept.map(({ line, what }) => `${place.packRelative}:${line}: ${what}`),
        ]);
      }
    }
  }
  return problems;
}

/** Where the pack says which rules it allows itself */
const declaringFile = (packDir: string): string => (isDefinedPack(packDir) ? PACK_FILE : 'apack.json');

/** Throws with everything the rules found, and with how to allow what a pack may */
export function refusePackRuleViolations(packDir: string, dirs?: readonly string[]): void {
  const problems = packRuleProblems(packDir, dirs);
  if (problems.size === 0) return;
  const blocks = [...problems].map(([key, found]) => {
    const rule = PACK_RULES.find((candidate) => candidate.key === key) as PackRule;
    const lines = [`  ${rule.rule}:`, ...found.map((problem) => `    - ${problem}`)];
    if (rule.switchable) lines.push(`    to allow this, put { "checks": { "allow": ["${key}"] } } in ${declaringFile(packDir)}`);
    return lines.join('\n');
  });
  throw new Error(`${problems.size} pack rule${problems.size === 1 ? '' : 's'} failed.\n\n${blocks.join('\n\n')}`);
}
