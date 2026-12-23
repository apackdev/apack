import path from 'node:path';
import { verifyPack } from '@apackdev/host/packs';
import { readPackBuildInputs, assertPackBuildInputsCurrent } from '@apackdev/host/build/pack-build-inputs';

/** Test the recorded compiler context; the Playwright runner's environment did not produce this build. */
export function assertPrebuiltPackCurrent(root: string, release: boolean): void {
  try {
    const dist = path.join(root, 'dist');
    const inputs = readPackBuildInputs(dist, verifyPack(dist));
    if (release && !inputs.options.includes('--release')) {
      throw new Error('The test invocation requires a --release build');
    }
    assertPackBuildInputsCurrent(root, inputs);
  } catch (cause) {
    throw new Error(
      `Cannot test the prebuilt pack at ${root}: ${cause instanceof Error ? cause.message : String(cause)}. `
        + `Run apack pack build${release ? ' --release' : ''} before testing again.`,
      { cause },
    );
  }
}
