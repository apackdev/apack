import { appState } from '../../app-state/index.ts';
import { packRecord } from '../installed.ts';
import type { PackRegistry } from '../registry.ts';

/**
 * Why a just-installed or updated pack isn't working, or undefined when it activated and
 * applied. A pack whose runtime fails to load registers nothing and never applies, so its
 * installed-packs entry has no lastError: the activation result, and the load problem the
 * registry recorded for it, have to be checked too.
 */
export function activationProblem(registry: Pick<PackRegistry, 'loadProblem'>, packId: string, activated: boolean): string | undefined {
  if (!activated) {
    const loadProblem = registry.loadProblem(packId);
    return loadProblem ? `failed to load: ${loadProblem}` : 'failed to load (see the app logs for the loader error)';
  }
  // An apply records failures (e.g. invalid flows) on the pack's record
  const applyError = packRecord(packId).lastError;
  if (applyError) return `its content failed to apply:\n${applyError}`;
  // The revision and failure marker commit together. Saving the diagnostic in the separate
  // installation file can fail, and reinstalling unchanged content skips that apply entirely.
  // Even a pack with no dependencies has a marker (the empty string).
  return Object.hasOwn(appState.get().failedAgainst, packId)
    ? 'its content failed to apply. See the app logs for details.'
    : undefined;
}
