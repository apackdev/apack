// Says when the build that is about to be driven is older than its source. Only says it: driving an old build is a
// thing one may want.
import * as fs from 'node:fs';
import path from 'node:path';
import { assertPackBuildCurrent } from '@apackdev/host/build/pack-receipt';
import { inputFiles, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { readsFile, treeFiles } from './lib/runner.ts';
import { PROGRAMS } from './lib/steps.ts';

/** The file of `files` that was written last, with when */
function newest(files: readonly string[]): { readonly file: string; readonly at: number } | undefined {
  const written = files.map((file) => ({ file, at: fs.statSync(path.join(REPO_ROOT, file)).mtimeMs }));
  return written.reduce<(typeof written)[number] | undefined>((last, each) => (last && last.at >= each.at ? last : each), undefined);
}

export function stalenessWarnings(): string[] {
  const warnings: string[] = [];
  try {
    assertPackBuildCurrent(path.join(REPO_ROOT, 'packages/default-setup'));
  } catch (error) {
    warnings.push(`the pack the app ships: ${error instanceof Error ? error.message : String(error)} (\`npm run build:default-setup\`)`);
  }
  const files = [...treeFiles(REPO_ROOT).keys()];
  for (const program of PROGRAMS) {
    const source = newest(files.filter((file) => readsFile(program, file)));
    const built = newest(program.outputs!.flatMap((dir) => inputFiles(path.join(REPO_ROOT, dir))));
    if (source && built && source.at > built.at) {
      warnings.push(`${program.cwd}: ${source.file} is newer than its build (\`npm run build:app\`)`);
    }
  }
  return warnings;
}

function main(): void {
  const warnings = stalenessWarnings();
  if (warnings.length === 0) return;
  console.warn('\n⚠ Build checks for the app you are about to drive:');
  for (const warning of warnings) console.warn(`    ${warning}`);
  console.warn('  Continuing with the selected build.\n');
}

if (import.meta.filename === process.argv[1]) main();
