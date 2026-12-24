import { appliedContent } from '../../app-state/index.ts';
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
    return loadProblem ? `it isn't running: ${loadProblem}` : "it isn't running. See Developer → Logs for details.";
  }
  // An apply records what it couldn't write on the pack's record
  const applyError = packRecord(packId).lastError;
  if (applyError) return `its content couldn't be applied:\n${applyError}`;
  // That record is a file of its own, which couldn't be written perhaps. That it failed is in the database with the
  // revision, for as long as the pack's content is the same: installing it again unchanged applies nothing
  return appliedContent.get(packId).failed ? "its content couldn't be applied. See Developer → Logs for details." : undefined;
}
