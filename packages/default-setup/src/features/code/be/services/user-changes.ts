import * as path from 'node:path';
import { realPathOf } from '../utils/real-path.ts';

/**
 * The files the user changed through the app, each by where it really is with when that last was. An agent's turn runs
 * beside the user in one folder, and is told from them by it (`turn-changes.ts`). This process's memory is enough: a
 * turn does not outlive it.
 */
const changed = new Map<string, number>();

/** Notes that the user wrote these files, or put them at a place or took them from it; a folder is all that is in it */
export async function noteUserChange(...files: string[]): Promise<void> {
  for (const file of files) changed.set(await realPathOf(path.resolve(file)), Date.now());
}

/** What the user changed through the app from a time on, a folder standing for what is in it */
export const userChangesSince = (time: number): string[] => [...changed].flatMap(([file, at]) => (at >= time ? [file] : []));
