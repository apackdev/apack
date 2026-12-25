// `apack pack add migration`: a change to stored data that comes with a version of the pack, or with `--app` of the app.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/host/pack-format';
import { MIGRATION_TARGET_PATTERN, type MigrationLine } from '@apackdev/sdk/framework';
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { renderTemplate } from '../../templates.ts';
import { openDefinition } from './definition.ts';
import { hasFlag, logCreated, parseFlag, writeNew } from './write.ts';

const HELP = `
Usage: apack pack add migration [version] [options]

Options:
  --version <version>    Target version (default: this pack's version)
  --app                  Target apack's version line instead of this pack's

A migration's version line says what its target is a version of. By default that is this pack's own
\`version\`, which is what moves when the pack does. --app puts it on apack's release line, for data
whose shape follows the app rather than the pack. Either way a target is a release — three numbers — and a
prerelease is normalised to the release it belongs to.

Example:
  apack pack add migration 0.2.0
  apack pack add migration --version 0.2.0
  apack pack add migration 0.4.1 --app
`.trim();

const releaseOf = (version: string): string => version.replace(/[-+].*$/, '');

export async function addMigration(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  // The app's versions are asked for: a pack's data usually changes when the pack does
  const line: MigrationLine = hasFlag(args, '--app') ? 'app' : 'pack';
  const { version: own = '0.1.0' } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version?: string };
  // The first argument that is not a flag: `add migration --app` names no version
  const asked = parseFlag(args, '--version') || args.find((arg) => !arg.startsWith('-')) || own;
  // The app reads a prerelease as its release, so a migration that targets a prerelease would never run
  const version = releaseOf(asked);
  if (!MIGRATION_TARGET_PATTERN.test(version)) {
    throw new Error(`"${asked}" is not a version a migration can target: give it as "major.minor.patch" (e.g. ${releaseOf(own)})`);
  }
  if (version !== asked) console.log(`  ${asked} targets its release, ${version}`);

  const name = `${line}_${version.replaceAll('.', '_')}`;
  const file = `src/migrations/${line}-${version}.ts`;
  const pack = openDefinition(root, PACK_FILE);
  pack.add(['migrations', line], version, name);
  pack.import(name, file);
  const created = writeNew(root, { [file]: renderTemplate('pack/src/migrations/migration.ts', { NAME: name }) });
  pack.save();

  console.log(`\nCreated migration targeting ${line === 'app' ? "apack's version" : "this pack's version"} "${version}":`);
  logCreated(created);
  console.log(`  ~ ${PACK_FILE} (migrations.${line}.${version})`);
  await regenerateAfterScaffold(root);
}
