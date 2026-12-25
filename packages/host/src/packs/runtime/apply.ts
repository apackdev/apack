import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { createLogger } from '@apackdev/sdk/events';
import { boundEars } from '@apackdev/sdk/ears';
import { PACK_LAYOUT, packContentFiles } from '../layout.ts';
import { recordApplyOutcomes } from '../installed.ts';
import type { PackContentTarget } from '../registry.ts';
import { appliedContent } from '../../app-state/index.ts';
import { applyRecord, importCompiledContent } from '@apackdev/sdk/utils';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const logger = createLogger('pack-content');

/**
 * What a pack's compiled content is: their bytes, and the names of the files holding them. **Content only.**
 *
 * The names as well as the bytes, so that a content file that is added, dropped or renamed counts.
 *
 * **File times are deliberately not in here.** `placePack` copies into a fresh directory and renames it over the old
 * one, so every install leaves new files whatever they contain: with their mtimes hashed, a reinstall of the identical
 * pack would look like changed data, and every rebuild of `apack pack dev`, which reinstalls, would import every item
 * again. Content is what "changed" means here.
 *
 * So installing a pack again does not put its data back. Doing that on purpose is `importContent`
 * (`features/packs/asks.ts`), which Settings drives with a preview, a per-key selection and a collision mode, and which
 * leaves the recorded revision alone, so asking for the data again does not change what counts as changed.
 */
export function contentRevision(contentDir: string): string {
  const files = packContentFiles(contentDir);
  if (files.length === 0) return '';
  const hash = crypto.createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update(fs.readFileSync(path.join(contentDir, file)));
  }
  return hash.digest('hex').slice(0, 16);
}

export interface PackApplyFailure {
  packId: string;
  errors: string[];
}

function applyErrors(result: Record<string, { errors?: string[] }> | undefined): string[] {
  return Object.entries(result ?? {}).flatMap(([key, counts]) => (counts?.errors ?? []).map((e) => `${key}: ${e}`));
}

/**
 * Applies the packs whose compiled content isn't what was last applied of them, each by the same rule, whoever ships it:
 * one hash over the files in its content folder, and one record (`appliedContent`).
 *
 * An apply that reports errors (an item the database refused, say) failed: the error is the installed-packs entry's
 * `lastError`. Its revision is recorded like that of one that went well, with the mark that it failed, since the same
 * content would fail the same way at every start. It is applied again once the content changes.
 */
export function applyPacks(
  packs: Iterable<PackContentTarget>,
  importContent: typeof importCompiledContent = importCompiledContent,
): PackApplyFailure[] {
  const failures: PackApplyFailure[] = [];
  const outcomes = new Map<string, string | undefined>();

  for (const pack of packs) {
    const { id: packId } = pack;
    const contentDir = path.join(pack.dir, PACK_LAYOUT.contentDir);
    const currentHash = fs.existsSync(contentDir) ? contentRevision(contentDir) : '';
    const applied = appliedContent.get(packId);
    if (!currentHash) {
      // Nothing to apply, so nothing of an earlier version's that failed
      outcomes.set(packId, undefined);
      if (applied.failed) boundEars().transact(() => appliedContent.record(packId, { failed: false, wrote: new Map() }));
      continue;
    }
    if (applied.revision === currentHash) {
      logger.info(`Pack apply skipped (unchanged): ${packId}`);
      continue;
    }

    logger.info(`Applying content for pack: ${packId}`);
    // What makes this an apply and not an import: what the last one wrote, which tells what the user changed or deleted from
    // what the pack did
    let record = applyRecord(new Map(Object.entries(applied.items)));
    let errors: string[];
    try {
      errors = applyErrors(boundEars().transact(() => importContent({ compiledDir: contentDir, applied: record })));
    } catch (err) {
      errors = [errorMessage(err)];
      // All of it is undone. An item noted as written would read as one that the user deleted, and never be written again
      record = applyRecord();
    }
    // Of one that failed too: the items that it could write are there, and the next apply has to know them for the pack's
    const { written, removed } = record;
    boundEars().transact(() =>
      appliedContent.record(packId, { revision: currentHash, failed: errors.length > 0, wrote: written, dropped: removed }),
    );
    if (errors.length > 0) {
      logger.error(`Failed to apply pack ${packId}:\n  ${errors.join('\n  ')}`);
      failures.push({ packId, errors });
      outcomes.set(packId, errors.join('\n'));
      continue;
    }
    outcomes.set(packId, undefined);
    logger.info(`Pack applied: ${packId}`);
  }

  recordApplyOutcomes(outcomes);
  return failures;
}
