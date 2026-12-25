// `src/__generated__/` alone, without a build: what an editor and a typecheck read of a pack.
import { GENERATED_DIR } from '@apackdev/host/pack-format';
import { readPackBuildInputs } from '@apackdev/host/build/pack-receipt';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { holdPackBuildLock } from './build-lock.ts';
import { checkoutFor } from './checkout-packages.ts';
import { isGenerated, replaceGenerated } from './generated-files.ts';
import { readPackDefinition } from './pack-definition.ts';

/** `apack pack build --codegen`: writes the generated modules, and answers how many files that is: none when they are current */
export async function runCodegen(root: string, { force = false }: { force?: boolean } = {}): Promise<number> {
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack build --codegen',
    onWait: (holder) => console.log(`Waiting for ${holder} to finish...`),
  });
  const inputs = readPackBuildInputs(root);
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
    // let that be the next step either way. A checkout has the packages, and npm would look for them in the registry
    const next = checkoutFor(root) ? 'apack pack build' : 'npm install';
    console.log(`\n  ${GENERATED_DIR}/ not generated: ${errorMessage(error)}. Run: ${next} (it generates them)`);
    return false;
  }
}
