// `apack pack validate`: what a pack declares, everything about it that can be checked without building it, and whether
// its `dist` is a build of what is there now. It reads and writes nothing in the pack, and runs none of its code.
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  generatePackFiles,
  hasDeclaredStateEntries,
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
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { packRuleProblems, PACK_RULES } from '../build/pack-rules.ts';
import { findPackRoot, readManifest } from '../utils';

const CHECKS = ['declared-sources', 'codegen', 'state-graph', 'source-rules'] as const;

/** The pack's `dist`: whether it is a build of the sources as they are, and what is in it */
export type PackBuildStatus =
  | { status: 'none' }
  | { status: 'stale'; problem: string }
  | { status: 'current'; options: readonly string[]; revision: string; content?: ContentIndex };

export interface PackReport extends PackValidation {
  readonly root: string;
  /** Absent when it could not be read or is not valid */
  readonly manifest?: PackManifest;
  readonly build: PackBuildStatus;
}

export async function validatePack(root: string): Promise<PackReport> {
  const { manifest, diagnostics } = checkManifest(root);
  if (!manifest) {
    const skipped = CHECKS.map((check) => ({ check, reason: 'Requires a valid manifest.' }));
    return { root, ...packValidation(diagnostics, skipped), build: buildStatus(root) };
  }
  const packId = manifest.id;
  const skippedChecks: SkippedPackCheck[] = [];
  const sources = validatePackSources(root, manifest);
  diagnostics.push(...sources.diagnostics);
  const skipGraph = (reason: string) => {
    if (hasDeclaredStateEntries(manifest)) skippedChecks.push({ check: 'state-graph', reason });
  };
  if (sources.status !== 'valid') {
    const reason = 'Requires the declared files to be there and to export what is declared.';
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
  // Rules on the source say nothing about the checks above, so they run whatever those found
  for (const [key, found] of packRuleProblems(root)) {
    const rule = PACK_RULES.find((candidate) => candidate.key === key)?.rule ?? '';
    for (const problem of found) {
      diagnostics.push({ code: `rule.${key}`, severity: 'error', packId, path: [], message: `${problem}  (${key}: ${rule})` });
    }
  }
  return { root, manifest, ...packValidation(diagnostics, skippedChecks), build: buildStatus(root) };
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
    const { revision, content } = readPackBuild(dist);
    return { status: 'current', options: readPackReceipt(dist)!.options, revision, ...(content && { content }) };
  } catch (error) {
    return { status: 'stale', problem: errorMessage(error) };
  }
}

/** What the pack declares, by kind */
function declarations(manifest: PackManifest): [kind: string, names: string[]][] {
  const { help, ...extensions } = manifest.extensions ?? {};
  const declared: Record<string, object | undefined> = {
    features: manifest.features,
    entities: manifest.data?.entities,
    relations: manifest.data?.relations,
    ...extensions,
    content: { ...manifest.content?.sources, ...manifest.content?.datasets },
    lifecycle: manifest.lifecycle,
    'app migrations': manifest.migrations?.app,
    'pack migrations': manifest.migrations?.pack,
  };
  return [
    ...Object.entries(declared).map(([kind, entries]): [string, string[]] => [kind, Object.keys(entries ?? {})]),
    ['roles', manifest.data?.roles ?? []] satisfies [string, string[]],
    ['help', help ? [help.path] : []] satisfies [string, string[]],
  ].filter((entry): entry is [string, string[]] => entry[1]!.length > 0);
}

function printReport({ root, manifest, status, diagnostics, skippedChecks, build }: PackReport): void {
  if (manifest) {
    console.log(`${manifest.name} (${manifest.id}) ${manifest.version}, at ${root}\n`);
    for (const [kind, names] of declarations(manifest)) console.log(`  ${kind}: ${names.join(', ')}`);
  } else console.log(`The pack at ${root}`);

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
  const report = await validatePack(findPackRoot(process.cwd()));
  if (args.includes('--json')) console.log(JSON.stringify(report));
  else printReport(report);
  if (report.status !== 'valid') process.exitCode = report.status === 'invalid' ? 1 : 2;
}
