import type { Services } from '../../../replaced/services.ts';

/**
 * The folder a thread works in: the one this message names (a new thread opened on a project), the one its session has
 * been running in, wherever the user has gone since, and for a thread with neither, the project open in the app.
 */
export function threadFolder(services: Services, state: { cwd?: string } | undefined, named?: string): string | undefined {
  return named || state?.cwd || services.cli.workingFolder();
}
