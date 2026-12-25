import { assertPackBuildCurrent } from '@apackdev/host/build/pack-receipt';

/** Refuses to test a `dist` that isn't a whole build of the pack's sources as they are, or not the one that ships if asked */
export function assertPrebuiltPackCurrent(root: string, release: boolean): void {
  const { options } = assertPackBuildCurrent(root);
  if (release && !options.includes('--release')) {
    throw new Error(`The build of the pack at ${root} isn't the one that ships. Run "apack pack build --release"`);
  }
}
