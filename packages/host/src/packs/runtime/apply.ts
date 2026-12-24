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
import { describeContentKey } from '@apackdev/sdk/content';
import type { ContentOffer } from '@apackdev/sdk/utils';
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

/** What each kind of offer says, in the one log line that reports them */
const OFFER_SENTENCE: Record<ContentOffer['kind'], string> = {
  update: 'have your edits and a newer version waiting',
  removed: 'you edited and the pack no longer ships',
};

/**
 * One line per kind of decision the user now has, so an apply says what it left outstanding even when
 * nobody opens the page that asks for them.
 *
 * Named rather than keyed, because a content key is `%5B%22Memo%22...` and nobody reads that: the key
 * holds the entity type and the item's identity, and `describeContentKey` is what renders them. The keys
 * are in the event's meta for whoever is tracing one.
 */
function reportOffers(packId: string, offers: ReadonlyMap<string, ContentOffer>): void {
  for (const kind of Object.keys(OFFER_SENTENCE) as ContentOffer['kind'][]) {
    const of = [...offers].filter(([, offer]) => offer.kind === kind);
    if (of.length === 0) continue;
    const named = of.map(([key, offer]) => `${describeContentKey(key)} (${offer.parts.join(', ')})`);
    logger.warn(`${of.length} of ${packId}'s items ${OFFER_SENTENCE[kind]}:\n  ${named.join('\n  ')}`, {
      packId,
      items: Object.fromEntries(of),
    });
  }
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
    let errors: string[];
    /**
     * The record that makes this an apply rather than an import: what the last one wrote per item, the keys
     * this run's content declares, and what this run then did. It is the only thing that says that the user
     * destroyed an entity, or changed a field of one that the pack has changed as well.
     *
     * An import that the user asks for (`importContent`) starts with an empty one, which is what makes asking for a
     * pack's data back ask for the entities to come back.
     */
    let record = applyRecord(new Map(Object.entries(applied.items)));
    try {
      // `replace-on-collision` is what the appliers do by default — they branch only on `keep-existing` and
      // `wipe-and-replace` — so naming it changes nothing and says what this is
      errors = applyErrors(
        boundEars().transact(() =>
          importContent({
            compiledDir: contentDir,
            mode: 'replace-on-collision',
            applied: record,
          }),
        ),
      );
    } catch (err) {
      errors = [errorMessage(err)];
      // All of it is undone. An item noted as written would read as one that the user deleted, and never be written again
      record = applyRecord();
    }
    /**
     * **Recorded whether or not the run succeeded, because what it wrote is written either way.** A run that
     * imported fifty items and failed on the next has changed fifty entities, and the revision moves with
     * them — so nothing re-imports them until the content changes again, and leaving them out would make a
     * later apply read all fifty as the user's.
     *
     * The revision is also the skip gate, which is why it belongs with the items rather than beside them:
     * a revision recorded without the items it describes, or the other way round, is the state in which
     * every item of a pack reads as the user's.
     */
    boundEars().transact(() => {
      appliedContent.record(packId, {
        revision: currentHash,
        failed: errors.length > 0,
        wrote: record.written,
        dropped: record.removed,
        offers: record.offers,
        reached: record.defined,
      });
    });
    reportOffers(packId, record.offers);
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
