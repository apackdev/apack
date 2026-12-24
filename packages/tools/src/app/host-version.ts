import { readPackText } from '@apackdev/pack-build';

/** The versions of apack that the pack at `root` says it runs in, as a range. Its source says so, built or not */
export const packHostVersion = (root: string): string => readPackText(root).hostVersion ?? '*';
