// The script editors' definitions, kept from one development build to the next. Making them takes most of the time of such
// a build, and most edits leave them as they are: no page, prompt or flow is among the files they are made from.
//
// Which file a module's name means depends on which files there are, and what TypeScript then writes on what is in those it
// reads. So the key is over both, over what is installed and over the kept texts themselves: whatever moved any of these
// has the definitions made anew. Only a development build comes here. What ships is always made from the sources.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { hash } from 'node:crypto';
import ts from 'typescript';
import type { LanguageSource } from '../pack-build/index.ts';
import { GENERATED_DIR } from '@apackdev/host/pack-format';
import { packInputFiles } from '@apackdev/host/build/pack-inputs';
import { changedPackBuildInputs, readPackBuildInputs, type PackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import { bundleDslDefs, type DslDefinitions } from './dsl-defs.ts';
import { sdkVersion } from '../utils.ts';

export interface KeptDefinitions extends DslDefinitions {
  /** Whether an earlier build made them */
  readonly kept?: boolean;
}

/**
 * The inputs that say what a module's name means and what is installed, though no module names them: a `package.json` or a
 * tsconfig wherever it is, and every file at the pack's root, where a package manager has its lockfile
 */
const CONFIGURATION = /^[^/]+$|\/(?:package|tsconfig[^/]*)\.json$/;

/** What `bundleDslDefs` makes of these inputs, from an earlier development build when that made it of the same */
export async function keptDslDefs(
  root: string,
  languages: Readonly<Record<string, LanguageSource>>,
  inputs: PackBuildInputs,
): Promise<KeptDefinitions> {
  const file = path.join(root, PACK_WORK_DIR, 'definitions.json');
  const names = Object.keys(inputs.files);
  const contentOf = (name: string) =>
    Object.hasOwn(inputs.files, name) ? inputs.files[name] : hash('sha256', fs.readFileSync(path.resolve(root, name)), 'hex');
  /** With `read` relative to the pack, so that in a copy of it they are the copy's files */
  const keyOf = ({ definitions, read }: DslDefinitions): string => {
    const contents = [...names.filter((name) => CONFIGURATION.test(name)), ...read].map((name) => [name, contentOf(name)]);
    const generated = packInputFiles(path.join(root, GENERATED_DIR));
    const madeBy = [ts.version, sdkVersion()];
    return hash('sha256', JSON.stringify([languages, names, generated, contents, inputs.packages, madeBy, definitions]), 'hex');
  };

  try {
    const { key, ...last } = JSON.parse(fs.readFileSync(file, 'utf8')) as DslDefinitions & { key: string };
    if (key === keyOf(last)) return { ...last, read: last.read.map((name) => path.resolve(root, name)), kept: true };
  } catch {
    // None are kept, what is there isn't whole, or a file they were made from is gone
  }
  const made = await bundleDslDefs(root, languages);
  // An edit made meanwhile may be in them or not, so of those it isn't known what they were made from
  if (made.read.length > 0 && changedPackBuildInputs(inputs, readPackBuildInputs(root)).length === 0) {
    const kept = { ...made, read: made.read.map((name) => path.relative(root, name).split(path.sep).join('/')) };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ key: keyOf(kept), ...kept }));
  }
  return made;
}
