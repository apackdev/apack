import { isDefinedPack, readPackText } from '@apackdev/pack-build';
import { readManifest } from '../utils';

/** The versions of apack that the pack at `root` says it runs in, as a range. Its source says so, built or not */
export const packHostVersion = (root: string): string => (isDefinedPack(root) ? readPackText(root) : readManifest(root)).hostVersion ?? '*';
