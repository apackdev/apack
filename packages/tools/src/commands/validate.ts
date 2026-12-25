// `apack pack validate`: what a pack is, everything about it that can be checked without building it, and whether its
// `dist` is a build of what is there now. A pack is what its `pack.ts` defines, so its modules are run, as a build runs
// them, and the typed doors they import are written.
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  packValidation,
  readPackText,
  validatePackGraphs,
  type PackDiagnostic,
  type PackValidation,
  type SkippedPackCheck,
} from '../pack-build/index.ts';
import { GENERATED_DIR, PACK_FILE } from '@apackdev/host/pack-format';
import { readPackBuild } from '@apackdev/host/packs';
import { readPackReceipt, staleBuildReason } from '@apackdev/host/build/pack-receipt';
import type { ContentIndex } from '@apackdev/sdk/content';
import { PackDefinitionError, type FeatureManifest, type PackManifest } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { holdPackBuildLock } from '../build/build-lock.ts';
import { readPackDefinition } from '../build/pack-definition.ts';
import { packRuleProblems, PACK_RULES } from '../build/pack-rules.ts';
import { findPackRoot } from '../utils.ts';

/** The pack's `dist`: whether it is a build of the sources as they are, and what is in it */
export type PackBuildStatus = { status: 'none' } | { status: 'stale'; problem: string } | CurrentBuild;

interface CurrentBuild {
  readonly status: 'current';
  readonly options: readonly string[];
  readonly revision: string;
  readonly content?: ContentIndex;
}

export interface PackReport extends PackValidation {
  readonly root: string;
  /** Absent when the pack can't be read */
  readonly manifest?: PackManifest;
  readonly build: PackBuildStatus;
}

/** What a pack is found to be, before its sources are held to the rules */
type CheckedPack = Pick<PackReport, 'manifest' | 'diagnostics' | 'skippedChecks'>;

export async function validatePack(root: string): Promise<PackReport> {
  const { diagnostics, skippedChecks, ...read } = await checkDefinition(root);
  // Rules on the source say nothing about the checks above, so they run whatever those found. The tests are held to them as
  // well, as `apack pack test` holds them before it runs any
  const rules = checkRules(root);
  const checked = packValidation([...diagnostics, ...rules.diagnostics], [...skippedChecks, ...rules.skippedChecks]);
  return { root, ...read, ...checked, build: buildStatus(root) };
}

function checkRules(root: string): Pick<CheckedPack, 'diagnostics' | 'skippedChecks'> {
  try {
    readPackText(root);
  } catch {
    return { diagnostics: [], skippedChecks: [{ check: 'source-rules', reason: `Requires a ${PACK_FILE} that says which it allows.` }] };
  }
  const diagnostics = [...packRuleProblems(root, ['src', 'tests'])].flatMap(([key, found]) => {
    const { rule } = PACK_RULES.find((candidate) => candidate.key === key)!;
    return found.map((problem): PackDiagnostic => ({
      code: `rule.${key}`,
      severity: 'error',
      path: [],
      message: `${problem}  (${key}: ${rule})`,
    }));
  });
  return { diagnostics, skippedChecks: [] };
}

/** That the pack runs and holds together, and what its machines send each other */
async function checkDefinition(root: string): Promise<CheckedPack> {
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack validate',
    onWait: (holder) => console.error(`Waiting for ${holder} to finish...`),
  });
  const found = (severity: PackDiagnostic['severity'], messages: readonly string[]) =>
    messages.map((message): PackDiagnostic => ({ code: 'definition', severity, path: [], message }));
  try {
    const { manifest, machines, warnings } = await readPackDefinition(root);
    const { diagnostics, skippedChecks } = validatePackGraphs(root, machines);
    return { manifest, diagnostics: [...found('warning', warnings), ...diagnostics], skippedChecks };
  } catch (error) {
    const skipped: SkippedPackCheck = { check: 'state-graph', reason: 'Requires a pack that can be read.' };
    return {
      diagnostics: found('error', error instanceof PackDefinitionError ? error.problems : [errorMessage(error)]),
      skippedChecks: [skipped],
    };
  }
}

function buildStatus(root: string): PackBuildStatus {
  const dist = path.join(root, 'dist');
  if (!fs.existsSync(dist)) return { status: 'none' };
  try {
    const problem = staleBuildReason(root);
    if (problem) return { status: 'stale', problem };
    const { revision, content } = readPackBuild(dist);
    const { options } = readPackReceipt(dist)!;
    return { status: 'current', options, revision, ...(content && { content }) };
  } catch (error) {
    return { status: 'stale', problem: errorMessage(error) };
  }
}

/** Each kind with the names there are of it, the items of a list or the keys of a record. A kind there is nothing of is left out */
function named(kinds: Readonly<Record<string, object | undefined>>): [kind: string, names: string][] {
  return Object.entries(kinds)
    .map(([kind, parts = {}]): [string, string] => [kind, (Array.isArray(parts) ? parts : Object.keys(parts)).join(', ')])
    .filter(([, names]) => names !== '');
}

const partsOf = ({ settings, ...feature }: FeatureManifest) => {
  const { views, commands, entities, relations, roles, ranks, projections, services, flowEvents, steps, artifacts, blocks } = feature;
  return named({
    views,
    commands,
    settings: settings?.schema.properties as object | undefined,
    entities,
    relations,
    roles,
    ranks,
    projections,
    services,
    'flow events': flowEvents,
    steps,
    artifacts,
    blocks,
  });
};

/** What the pack has beside its features */
const sharedParts = ({ settings, scripts = [], flows = [], content, migrations, ...pack }: PackManifest) =>
  named({
    settings,
    scripts: scripts.map(({ id }) => id),
    flows: flows.map(({ id }) => id),
    content,
    'editor languages': pack.dsl,
    'text editor': pack.textEditor,
    'app extensions': pack.appExtensions,
    'app migrations': migrations?.app,
    'pack migrations': migrations?.pack,
  });

/** How many there are of a kind, and each by its name with what is said of it */
function printItems(kind: string, count: number, items: ReadonlyArray<readonly [name: string, about?: string]>): void {
  console.log(`\n${kind}: ${count}`);
  for (const [name, about] of items) console.log(`  ${name}${about ? `: ${about}` : ''}`);
}

/** Every script and flow, and every item of the content the pack was built with */
function printContents({ scripts = [], flows = [] }: PackManifest, build: PackBuildStatus): void {
  for (const [kind, shipped] of Object.entries({ scripts, flows })) {
    const items = shipped.map(({ id, label, description }) => [id, [label, description].filter(Boolean).join('. ')] as const);
    if (items.length > 0) printItems(kind, items.length, items);
  }
  const content = build.status === 'current' ? build.content : undefined;
  for (const { key, count, items } of content?.entries ?? []) {
    const about = items.map((item) => [item.key, item.description] as const);
    printItems(`content ${key}`, count, about);
  }
}

function printReport({ root, manifest, status, diagnostics, skippedChecks, build }: PackReport, contents: boolean): void {
  if (manifest) {
    const host = manifest.hostVersion ? ` for apack ${manifest.hostVersion}` : '';
    console.log(`${manifest.name} (${manifest.id}) ${manifest.version}${host}, at ${root}\n`);
    for (const [id, feature] of Object.entries(manifest.features)) {
      console.log(`  feature ${id}: ${feature.description}`);
      if (contents) for (const [kind, names] of partsOf(feature)) console.log(`    ${kind}: ${names}`);
    }
    for (const [kind, names] of sharedParts(manifest)) console.log(`  ${kind}: ${names}`);
  } else console.log(`The pack at ${root}`);
  if (manifest && contents) printContents(manifest, build);

  for (const [severity, heading, symbol] of [
    ['warning', 'Warnings', '!'],
    ['error', 'Errors', 'x'],
  ] as const) {
    const issues = diagnostics.filter((issue) => issue.severity === severity);
    if (issues.length > 0) console.log(`\n${heading}:`);
    for (const { message } of issues) console.log(`  ${symbol} ${message}`);
  }
  if (skippedChecks.length > 0) console.log('\nNot checked:');
  for (const { check, reason } of skippedChecks) console.log(`  - ${check}: ${reason}`);

  console.log('');
  if (!fs.existsSync(path.join(root, GENERATED_DIR))) {
    console.log('Generated files: none. "apack pack build --codegen" writes them, for an editor and a typecheck to read.');
  }
  if (build.status === 'none') console.log('Build: none. Run "apack pack build".');
  else if (build.status === 'stale') console.log(`Build: out of date (${build.problem}). Run "apack pack build".`);
  else console.log(`Build: current${build.options.length > 0 ? ` (${build.options.join(' ')})` : ''}, revision ${build.revision}`);
  console.log(status === 'valid' ? '\n+ Pack is valid' : `\nValidation ${status}.`);
}

export async function validate(args: string[]): Promise<void> {
  const [asJson, contents] = ['--json', '--contents'].map((flag) => args.includes(flag));
  if (asJson && contents) throw new Error('--json has the contents already, so it goes without --contents');
  const report = await validatePack(findPackRoot(process.cwd()));
  if (asJson) console.log(JSON.stringify(report));
  else printReport(report, contents);
  if (report.status !== 'valid') process.exitCode = report.status === 'invalid' ? 1 : 2;
}
