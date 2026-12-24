// `apack pack validate`: what a pack is, everything about it that can be checked without building it, and whether its
// `dist` is a build of what is there now. A pack is what its `pack.ts` defines, so its modules are run, as a build runs
// them, and the typed doors they import are written. Of one that is declared by an `apack.json` nothing is run or written.
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  generatePackFiles,
  hasDeclaredStateEntries,
  isDefinedPack,
  validateManifest,
  validatePackGraphs,
  validatePackSources,
} from '@apackdev/pack-build';
import {
  packValidation,
  type ContentIndex,
  type PackDiagnostic,
  type PackManifest,
  type PackValidation,
  type SkippedPackCheck,
} from '@apackdev/pack-format';
import { compileSettingsDefinition, readPackBuild, settingsDeclarationDiagnostics } from '@apackdev/host/packs';
import { readPackReceipt, staleBuildReason } from '@apackdev/host/build/pack-receipt';
import { PackDefinitionError, type PackEventContracts } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { holdPackBuildLock } from '../build/build-lock.ts';
import { readPackDefinition } from '../build/pack-definition.ts';
import { packRuleProblems, PACK_RULES } from '../build/pack-rules.ts';
import { findPackRoot, readManifest } from '../utils';

const CHECKS = ['declared-sources', 'codegen', 'state-graph', 'source-rules'] as const;

/** The pack's `dist`: whether it is a build of the sources as they are, and what is in it */
export type PackBuildStatus = { status: 'none' } | { status: 'stale'; problem: string } | CurrentBuild;

interface CurrentBuild {
  readonly status: 'current';
  readonly options: readonly string[];
  readonly revision: string;
  /** What each feature takes and sends */
  readonly events: PackEventContracts;
  readonly content?: ContentIndex;
}

export interface PackReport extends PackValidation {
  readonly root: string;
  /** Absent when it could not be read or is not valid */
  readonly manifest?: PackManifest;
  readonly build: PackBuildStatus;
}

/** What a pack is found to be, before its sources are held to the rules */
interface CheckedPack {
  readonly manifest?: PackManifest;
  readonly diagnostics: PackDiagnostic[];
  readonly skippedChecks: SkippedPackCheck[];
}

export async function validatePack(root: string): Promise<PackReport> {
  const { manifest, diagnostics, skippedChecks } = isDefinedPack(root) ? await checkDefinition(root) : await checkDeclarations(root);
  // Rules on the source say nothing about the checks above, so they run whatever those found. The tests are held to them as
  // well, as `apack pack test` holds them before it runs any
  if (!skippedChecks.some(({ check }) => check === 'source-rules')) {
    for (const [key, found] of packRuleProblems(root, ['src', 'tests'])) {
      const rule = PACK_RULES.find((candidate) => candidate.key === key)?.rule ?? '';
      for (const problem of found) {
        const message = `${problem}  (${key}: ${rule})`;
        diagnostics.push({ code: `rule.${key}`, severity: 'error', packId: manifest?.id, path: [], message });
      }
    }
  }
  return { root, ...(manifest && { manifest }), ...packValidation(diagnostics, skippedChecks), build: buildStatus(root) };
}

/** Of a pack that is defined by a `pack.ts`: that it runs and holds together, and what its machines send each other */
async function checkDefinition(root: string): Promise<CheckedPack> {
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack validate',
    onWait: (holder) => console.error(`Waiting for ${holder} to finish...`),
  });
  try {
    const { manifest, warnings } = await readPackDefinition(root);
    const { diagnostics, skippedChecks } = validatePackGraphs(root, manifest);
    return {
      manifest,
      diagnostics: [...warnings.map((message) => ofDefinition('warning', message)), ...diagnostics],
      skippedChecks: [...skippedChecks],
    };
  } catch (error) {
    return {
      diagnostics: (error instanceof PackDefinitionError ? error.problems : [errorMessage(error)]).map((problem) =>
        ofDefinition('error', problem),
      ),
      skippedChecks: [{ check: 'state-graph', reason: 'Requires a pack that can be read.' }],
    };
  }
}

const ofDefinition = (severity: PackDiagnostic['severity'], message: string): PackDiagnostic => ({
  code: 'definition',
  severity,
  path: [],
  message,
});

async function checkDeclarations(root: string): Promise<CheckedPack> {
  const { manifest, diagnostics } = checkManifest(root);
  if (!manifest) {
    return { diagnostics, skippedChecks: CHECKS.map((check) => ({ check, reason: 'Requires a valid manifest.' })) };
  }
  const packId = manifest.id;
  const skippedChecks: SkippedPackCheck[] = [];
  const sources = validatePackSources(root, manifest);
  diagnostics.push(...sources.diagnostics);
  const skipGraph = (reason: string) => {
    if (hasDeclaredStateEntries(manifest)) skippedChecks.push({ check: 'state-graph', reason });
  };
  if (sources.status !== 'valid') {
    const reason = 'Requires the declared files to be there.';
    skippedChecks.push({ check: 'codegen', reason });
    skipGraph(reason);
  } else {
    try {
      // In memory: it checks exports, contracts and settings, and writes no file
      await generatePackFiles(manifest, { packRoot: root, validateSettings: compileSettingsDefinition });
      const graphs = validatePackGraphs(root, manifest);
      diagnostics.push(...graphs.diagnostics);
      skippedChecks.push(...graphs.skippedChecks);
    } catch (error) {
      diagnostics.push({ code: 'codegen.failed', severity: 'error', packId, path: [], message: errorMessage(error) });
      skippedChecks.push({ check: 'remaining-codegen', reason: 'Code generation stops at its first error.' });
      skipGraph('Requires passing codegen.');
    }
  }
  return { manifest, diagnostics, skippedChecks };
}

function checkManifest(root: string): { manifest?: PackManifest; diagnostics: PackDiagnostic[] } {
  const { status, diagnostics } = validateManifest(path.join(root, 'apack.json'));
  if (status !== 'valid') return { diagnostics: [...diagnostics] };
  const manifest = readManifest(root);
  const settings = settingsDeclarationDiagnostics(manifest);
  return { ...(settings.length === 0 && { manifest }), diagnostics: [...diagnostics, ...settings] };
}

function buildStatus(root: string): PackBuildStatus {
  const dist = path.join(root, 'dist');
  if (!fs.existsSync(dist)) return { status: 'none' };
  try {
    const problem = staleBuildReason(root);
    if (problem) return { status: 'stale', problem };
    const { revision, content, snapshot } = readPackBuild(dist);
    const { options } = readPackReceipt(dist)!;
    return { status: 'current', options, revision, events: snapshot.eventContracts ?? {}, ...(content && { content }) };
  } catch (error) {
    return { status: 'stale', problem: errorMessage(error) };
  }
}

/** What the pack declares besides its features, by kind */
function declarations(manifest: PackManifest): [kind: string, names: string[]][] {
  const { help, ...extensions } = manifest.extensions ?? {};
  const declared: Record<string, object | undefined> = {
    entities: manifest.data?.entities,
    relations: manifest.data?.relations,
    ...extensions,
    content: { ...manifest.content?.sources, ...manifest.content?.datasets },
    lifecycle: manifest.lifecycle,
    steps: Object.assign({}, ...Object.values(manifest.definition?.features ?? {}).map(({ steps }) => steps)),
    'app migrations': manifest.migrations?.app,
    'pack migrations': manifest.migrations?.pack,
  };
  return [
    ...Object.entries(declared).map(([kind, entries]): [string, string[]] => [kind, Object.keys(entries ?? {})]),
    ['roles', manifest.data?.roles ?? []] satisfies [string, string[]],
    ['scripts', idsOf(manifest.definition?.scripts)] satisfies [string, string[]],
    ['flows', idsOf(manifest.definition?.flows)] satisfies [string, string[]],
    ['help', help ? [help.path] : []] satisfies [string, string[]],
  ].filter((entry): entry is [string, string[]] => entry[1]!.length > 0);
}

const idsOf = (shipped: ReadonlyArray<{ readonly id: string }> = []) => shipped.map(({ id }) => id);

/** The events that cross each feature's edge, every script and flow, and every compiled item */
function printContents({ definition }: PackManifest, { events, content }: CurrentBuild): void {
  const names = (types: readonly string[]) => types.join(', ') || 'nothing';
  for (const [feature, { system, surface }] of Object.entries(events)) {
    console.log(`\nfeature ${feature}`);
    if (system) console.log(`  its system takes ${names(system.incoming)}\n  and sends ${names(system.outgoing)}`);
    if (surface) console.log(`  its surface takes ${names(surface.receives)}`);
  }
  for (const [kind, shipped = []] of [
    ['scripts', definition?.scripts],
    ['flows', definition?.flows],
  ] as const) {
    if (shipped.length > 0) console.log(`\n${kind}: ${shipped.length}`);
    for (const { id, label, description } of shipped) console.log(`  ${id}: ${[label, description].filter(Boolean).join('. ')}`);
  }
  for (const { key, count, items } of content?.entries ?? []) {
    console.log(`\ncontent ${key}: ${count}`);
    for (const item of items) console.log(`  ${item.key}${item.description ? `: ${item.description}` : ''}`);
  }
}

function printReport({ root, manifest, status, diagnostics, skippedChecks, build }: PackReport, contents: boolean): void {
  if (manifest) {
    const host = manifest.hostVersion ? ` for apack ${manifest.hostVersion}` : '';
    console.log(`${manifest.name} (${manifest.id}) ${manifest.version}${host}, at ${root}\n`);
    for (const [id, { description }] of Object.entries(manifest.features ?? {})) console.log(`  feature ${id}: ${description}`);
    for (const [kind, names] of declarations(manifest)) console.log(`  ${kind}: ${names.join(', ')}`);
  } else console.log(`The pack at ${root}`);
  if (manifest && contents && build.status === 'current') printContents(manifest, build);

  for (const [severity, heading, symbol] of [
    ['warning', 'Warnings', '!'],
    ['error', 'Errors', 'x'],
  ] as const) {
    const issues = diagnostics.filter((issue) => issue.severity === severity);
    if (issues.length > 0) console.log(`\n${heading}:`);
    for (const issue of issues) {
      console.log(`  ${symbol} ${issue.message}`);
      if (issue.suggestion) console.log(`    ${issue.suggestion}`);
    }
  }
  if (skippedChecks.length > 0) console.log('\nNot checked:');
  for (const { check, reason } of skippedChecks) console.log(`  - ${check}: ${reason}`);

  console.log('');
  if (!fs.existsSync(path.join(root, 'src', '__generated__'))) {
    console.log('Generated files: none. "apack pack build --codegen" writes them, for an editor and a typecheck to read.');
  }
  if (build.status === 'none') console.log('Build: none. Run "apack pack build".');
  else if (build.status === 'stale') console.log(`Build: out of date, since ${build.problem}. Run "apack pack build".`);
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
