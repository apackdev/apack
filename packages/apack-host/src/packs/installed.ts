/**
 * What the app has recorded about the external packs it has.
 *
 * `installed-packs.json` is not the list of installed packs — `packs/<id>/` is, and `readInstalledPackBuilds`
 * (`discovery.ts`) reads it independently of build validity. This file is a side table keyed by pack id, holding only what the
 * directory cannot say: the user's enabled choice, where an install came from, and what the last apply and
 * update check found. A pack with no row is installed all the same; development installs can write
 * the directory without recording an update source.
 *
 * Lives outside LMDB because packs must register before EARS hydration. It is not a registry: a registry
 * is the in-process collection packs register into (`createPackRegistry()`), and this is the record on
 * disk.
 */

import * as fs from 'fs';
import { createLogger } from '@apackdev/sdk/logger';
import { publishFile } from '../durable-file.ts';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { PACK_ID_PATTERN } from '@apackdev/sdk/ids';

const logger = createLogger('installed-packs');

/** What the app has recorded about one pack. Every field is something the packs directory cannot answer. */
export interface PackRecord {
  id: string;
  enabled: boolean;
  /** Only explicit app ownership permits refresh from the shipped build. Absence means user-owned. */
  updatesWith?: 'app' | 'user';
  /** Published shipped files last accepted for an app-owned installation. */
  shippedRevision?: string;
  /** Deliberate removal: boot must not put the shipped build back. Independent of enablement. */
  suppressAppInstall?: true;
  /** When it was first recorded as installed; absent for unrecorded development installs */
  installedAt?: string;
  /** The GitHub slug an update reinstalls from; absent for local and URL installs */
  installedFrom?: string;
  availableVersion?: string;
  /** Release tag for availableVersion, so updates install exactly what the check found. */
  availableTag?: string;
  /** Why the pack's last install or boot apply failed; cleared on the next successful apply. */
  lastError?: string;
  /** Why the last update check couldn't finish or confirm compatibility (rate limit, private repo, …) */
  updateCheckError?: string;
}

interface InstalledPacksFile {
  packs: PackRecord[];
}

function getInstalledPacksPath(): string {
  return resolveAppEnvironment().installedPacksFile;
}

/** A row that can be written back, including when it comes from a placement journal. */
export function isPackRecord(row: unknown): row is PackRecord {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const record = row as Partial<PackRecord>;
  return (
    typeof record.id === 'string'
    && PACK_ID_PATTERN.test(record.id)
    && typeof record.enabled === 'boolean'
    && [
      record.installedAt,
      record.installedFrom,
      record.availableVersion,
      record.availableTag,
      record.lastError,
      record.updateCheckError,
    ].every((value) => value === undefined || typeof value === 'string')
    && (record.updatesWith === undefined || record.updatesWith === 'app' || record.updatesWith === 'user')
    && (record.shippedRevision === undefined
      ? record.updatesWith !== 'app'
      : typeof record.shippedRevision === 'string' && /^[a-f0-9]{64}$/.test(record.shippedRevision))
    && (record.suppressAppInstall === undefined || record.suppressAppInstall === true)
  );
}

/**
 * The rows in `installedPacksPath` (the app's `installed-packs.json` by default).
 *
 * A missing file means no choices yet. Display code can fall back to defaults on an unreadable file.
 * Mutations and tools pass `strict` so that fallback can never overwrite the user's choices.
 */
export function readInstalledPacks(installedPacksPath = getInstalledPacksPath(), { strict = false } = {}): PackRecord[] {
  try {
    const data: InstalledPacksFile = JSON.parse(fs.readFileSync(installedPacksPath, 'utf-8'));
    if (
      strict
      && (!data
        || !Array.isArray(data.packs)
        || data.packs.some((row) => !isPackRecord(row?.enabled === undefined ? { ...row, enabled: true } : row)))
    ) {
      throw new Error('Invalid installed pack records');
    }
    if (strict && new Set(data.packs.map((e) => e.id)).size !== data.packs.length) {
      throw new Error('Duplicate installed pack records');
    }
    return (data.packs ?? []).map((e) => ({ ...e, enabled: e.enabled ?? true }));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    if (strict) throw new Error(`Cannot read ${installedPacksPath}: ${(err as Error).message}`, { cause: err });
    logger.warn('Failed to read the installed packs, starting fresh:', err as Error);
    return [];
  }
}

/** A decision that depends on an existing row must fail if the profile cannot be read. */
export function readPackRecord(id: string): PackRecord {
  return readInstalledPacks(undefined, { strict: true }).find((row) => row.id === id) ?? { id, enabled: true };
}

/** What the app has recorded, by pack id, for the packs it has recorded anything about. */
export function packRecords(): Map<string, PackRecord> {
  return new Map(readInstalledPacks().map((e) => [e.id, e]));
}

/**
 * What the app has recorded about `id` — a row of defaults when it has recorded nothing.
 *
 * A pack with no row is one nothing has decided anything about yet: enabled, from nowhere in particular,
 * with no apply or update check behind it. Callers get a whole record either way, so none of them repeats
 * what absence means.
 */
export function packRecord(id: string, records = packRecords()): PackRecord {
  return records.get(id) ?? { id, enabled: true };
}

/**
 * The packs the app has recorded as disabled.
 *
 * An unreadable record means no decisions can be read, and the app carries on with every pack enabled —
 * `readInstalledPacks` has already logged why. A tool reading a data dir the app isn't running on makes
 * the opposite choice (`database/schema.ts`): it refuses, because answering differently from the app
 * would have it read the database by a schema the app can't start with.
 */
export function disabledPackIds(installedPacksPath = getInstalledPacksPath()): ReadonlySet<string> {
  return new Set(
    readInstalledPacks(installedPacksPath)
      .filter((e) => !e.enabled)
      .map((e) => e.id),
  );
}

/**
 * Writes the record, reporting whether it reached disk: a caller acting on a user's decision says so.
 *
 * Durably, file and directory both synced before it reports success, because the packs system answers for an
 * install, an update, an enable or a removal once this returns: a record a power loss could revert would
 * undo a decision the user was told had been made.
 */
export function writeInstalledPacks(entries: PackRecord[], installedPacksPath = getInstalledPacksPath()): boolean {
  return saveInstalledPacks(entries, installedPacksPath) === 'saved';
}

type RecordWrite = 'saved' | 'failed' | 'NOT_DURABLE';

/** Only a failure before publication leaves the old row visible to the running app. */
function saveInstalledPacks(entries: PackRecord[], installedPacksPath: string): RecordWrite {
  const data: InstalledPacksFile = { packs: entries };
  try {
    publishFile(installedPacksPath, JSON.stringify(data, null, 2), { durable: true });
    return 'saved';
  } catch (err) {
    logger.error('Failed to write the installed packs:', err as Error);
    return (err as NodeJS.ErrnoException).code === 'NOT_DURABLE' ? 'NOT_DURABLE' : 'failed';
  }
}

/**
 * Applies `change` to what is recorded about `id` and writes the result.
 *
 * `change` is given the pack's row, or a row of defaults when it has none, and returns the row to keep or
 * `undefined` for "nothing to record" — which is how a pack that has decided nothing keeps no row at all.
 * Returning the row it was given writes nothing either.
 */
function changeRecord(id: string, change: (record: PackRecord) => PackRecord | undefined): RecordWrite {
  return updateInstalledPacks((entries) => {
    const existing = entries.find((e) => e.id === id);
    const next = change(existing ?? { id, enabled: true });
    return next === undefined || next === existing ? entries : addInstalledPack(entries, next);
  });
}

/**
 * The app enables a deliberate install or replacement. CLI and development installs preserve the user's
 * choice unless the pack was deliberately removed. Only the content applier can clear its last error.
 */
export function userInstallRow(installedFrom: string | undefined, enablement: 'enable' | 'preserve') {
  const installedAt = new Date().toISOString();
  return (previous: PackRecord): PackRecord => ({
    id: previous.id,
    enabled: enablement === 'enable' || !!previous.suppressAppInstall || previous.enabled,
    updatesWith: 'user',
    installedAt: previous.installedAt ?? installedAt,
    ...(installedFrom !== undefined && { installedFrom }),
    ...(previous.lastError !== undefined && { lastError: previous.lastError }),
  });
}

export function recordInstalled(id: string, installedFrom?: string): boolean {
  return changeRecord(id, userInstallRow(installedFrom, 'enable')) === 'saved';
}

/** Records the user's enable or disable choice. */
export function setPackEnabled(id: string, enabled: boolean): boolean {
  return savePackEnabled(id, enabled) === 'saved';
}

/** The live toggle has to follow a published choice even when the directory sync failed. */
export function savePackEnabled(id: string, enabled: boolean): RecordWrite {
  return changeRecord(id, (record) => ({ ...record, enabled }));
}

/** Record an install for the selected CLI or development profile and return whether to start it. */
export function recordUserInstall(file: string, id: string, installedFrom?: string): boolean {
  const records = readInstalledPacks(file, { strict: true });
  const old = records.find((record) => record.id === id) ?? { id, enabled: true };
  const next = userInstallRow(installedFrom, 'preserve')(old);
  if (!writeInstalledPacks([...records.filter((record) => record.id !== id), next], file)) {
    throw new Error(`Could not record the pack's source in ${file}`);
  }
  return next.enabled;
}

/** Records what an update check found for a pack, or why it couldn't say. */
export function recordUpdateCheck(id: string, found: Pick<PackRecord, 'availableVersion' | 'availableTag' | 'updateCheckError'>): boolean {
  return changeRecord(id, (record) => ({ ...record, ...found })) === 'saved';
}

/** An update preserves the chosen source and enablement. The old build's offer no longer applies. */
export function updatedPackRow({
  availableVersion: _version,
  availableTag: _tag,
  updateCheckError: _check,
  ...rest
}: PackRecord): PackRecord {
  return rest;
}

export function recordUpdateInstalled(id: string): boolean {
  return changeRecord(id, updatedPackRow) === 'saved';
}

/**
 * Records what each pack's apply came to.
 *
 * A row appears only when there is something to say: a pack that applied cleanly and has no row keeps
 * none, and one whose row carries an error from before has it cleared.
 */
export function recordApplyOutcomes(outcomes: ReadonlyMap<string, string | undefined>): boolean {
  if (!outcomes.size) return true;
  return (
    updateInstalledPacks((entries) => {
      const records = new Map(entries.map((entry) => [entry.id, entry]));
      let changed = false;
      for (const [id, problem] of outcomes) {
        const record = records.get(id) ?? { id, enabled: true };
        const lastError = problem || undefined;
        if (record.lastError === lastError) continue;
        records.set(id, { ...record, lastError });
        changed = true;
      }
      return changed ? [...records.values()] : entries;
    }) === 'saved'
  );
}

/**
 * Drops records for absent packs, retaining deliberate removal markers.
 *
 * Called at boot with the packs discovery just found, which is the one moment the answer is settled: an
 * install moves a pack's directory aside while it replaces it (`placePack`), so a prune that went by
 * what is on disk at any other time could throw away the enabled choice and install source of a pack
 * that is merely mid-install.
 */
export function forgetPacksExcept(installed: ReadonlySet<string>, installedPacksPath = getInstalledPacksPath()): boolean {
  return (
    updateInstalledPacks((entries) => {
      const kept = entries.filter((e) => installed.has(e.id) || e.suppressAppInstall);
      return kept.length === entries.length ? entries : kept;
    }, installedPacksPath) === 'saved'
  );
}

function addInstalledPack(entries: PackRecord[], pack: PackRecord): PackRecord[] {
  const idx = entries.findIndex((e) => e.id === pack.id);
  if (idx < 0) return [...entries, pack];
  const entry: PackRecord = { ...pack, installedAt: pack.installedAt ?? entries[idx].installedAt };
  return [...entries.slice(0, idx), entry, ...entries.slice(idx + 1)];
}

/** Applies `mutate` and writes the result, reporting whether what it changed reached disk. */
function updateInstalledPacks(mutate: (entries: PackRecord[]) => PackRecord[], installedPacksPath = getInstalledPacksPath()): RecordWrite {
  let entries: PackRecord[];
  try {
    entries = readInstalledPacks(installedPacksPath, { strict: true });
  } catch (err) {
    logger.error('Cannot change the installed packs:', err as Error);
    return 'failed';
  }
  const updated = mutate(entries);
  // A mutation that changed nothing writes nothing, so a data dir where nothing has been decided keeps no
  // record at all rather than gaining an empty one — and nothing was lost, so it reports success
  return updated === entries ? 'saved' : saveInstalledPacks(updated, installedPacksPath);
}
