// Codegen as the CLI runs it: `src/__generated__/` made again when the pack's sources ask for other files than are there.
import { generatePackFiles, isDefinedPack } from '@apackdev/pack-build';
import type { PackManifest } from '@apackdev/pack-format';
import { compileSettingsDefinition } from '@apackdev/host/packs';
import { readPackBuildInputs, type PackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { holdPackBuildLock } from './build-lock.ts';
import { GENERATED_DIR, isGenerated, replaceGenerated } from './generated-files.ts';
import { readPackDefinition } from './pack-definition.ts';
import { readValidManifest } from '../utils';

/**
 * Writes `src/__generated__/` for a pack declared by an `apack.json`, and answers how many files that is: none when they
 * are current. The caller holds the pack's build lock.
 */
export async function generatePackModules(
  root: string,
  manifest: PackManifest,
  inputs: PackBuildInputs,
  { force = false }: { force?: boolean } = {},
): Promise<number> {
  if (!force && isGenerated(root, inputs, manifest)) return 0;
  const files = await generatePackFiles(manifest, { packRoot: root, validateSettings: compileSettingsDefinition });
  return replaceGenerated(root, files, inputs, manifest);
}

/** `apack pack build --codegen`: the generated modules alone, for an editor and a typecheck to read */
export async function runCodegen(root: string, { force = false }: { force?: boolean } = {}): Promise<number> {
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack build --codegen',
    onWait: (holder) => console.log(`Waiting for ${holder} to finish...`),
  });
  const inputs = readPackBuildInputs(root);
  if (!isDefinedPack(root)) return generatePackModules(root, readValidManifest(root), inputs, { force });
  if (!force && isGenerated(root, inputs)) return 0;
  return replaceGenerated(root, (await readPackDefinition(root)).generated, inputs);
}

/**
 * Runs codegen after `apack pack add` or `apack pack init` wrote new files. Reading what a pack declares takes its own
 * `@apackdev/sdk`, which a pack scaffolded moments ago may not have installed: then the scaffold stands, and the pack's
 * `prepare` script generates when `npm install` runs.
 */
export async function regenerateAfterScaffold(root: string): Promise<boolean> {
  try {
    await runCodegen(root);
    return true;
  } catch (error) {
    // A name that doesn't resolve before `npm install` reads the same as a mistake in the pack, so say what happened and
    // let `npm install` be the next step either way
    console.log(`\n  ${GENERATED_DIR}/ not generated: ${errorMessage(error)}. Run: npm install (it generates them)`);
    return false;
  }
}
