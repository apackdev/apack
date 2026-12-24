// What the app does with packs when it is asked to: installs, updates, toggles and removes them, and writes their
// content. Whoever asks is told how it went; everyone who follows the packs sees what it changed.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { contentEntity, contentKeySelection, describeContentKey, previewPackContent } from '@apackdev/sdk/content';
import { transact, untypedWrite } from '@apackdev/sdk/ears';
import { getAppVersion, resolveAppEnvironment } from '@apackdev/sdk/env';
import type { CommandScope, PackManifest } from '@apackdev/sdk/framework';
import { HOST_PACK_ID, PACK_ID_PATTERN } from '@apackdev/sdk/ids';
import { createLogger } from '@apackdev/sdk/logger';
import { applyRecord, importCompiledContent, registeredContentKeys, type ContentSelection } from '@apackdev/sdk/utils';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { appliedContent } from '../../../app-state/index.ts';
import { discoverPackDirectories, installedPacks } from '../../../packs/discovery.ts';
import { readPackRecord, savePackEnabled, updatedPackRow, userInstallRow } from '../../../packs/installed.ts';
import {
  installPack,
  installPackFromGitHub,
  resolveInstallSourceKind,
  restoreShippedPack,
  uninstallPack,
  updateShippedPack,
  type InstallResult,
} from '../../../packs/installer.ts';
import { PACK_LAYOUT } from '../../../packs/layout.ts';
import { PackBusyError } from '../../../packs/operation-claims.ts';
import type { PackRegistry } from '../../../packs/registry.ts';
import { installDevPack } from '../../../packs/runtime/dev-install.ts';
import { activatePack, teardownPack, type PackBusTarget } from '../../../packs/runtime/lifecycle.ts';
import { clearPackRequireCache } from '../../../packs/runtime/loader.ts';
import { beginPlacement } from '../../../packs/runtime/placement.ts';
import { reloadPackById } from '../../../packs/runtime/reload.ts';
import { interruptedReplacementProblem } from '../../../packs/staging.ts';
import { checkForUpdates } from '../../../packs/updater.ts';
import type { CommandsFor } from '../../commands.ts';
import type { PacksAsks } from '../asks.ts';

const logger = createLogger('packs');

const isInstalled = (id: string) =>
  PACK_ID_PATTERN.test(id) && discoverPackDirectories(resolveAppEnvironment().packsDir).some((dir) => path.basename(dir) === id);

/** `include` as a window sends it (`null` for all of an entry's items, a list for some), as an import takes it */
const toContentSelection = (include: Record<string, string[] | null>): Record<string, ContentSelection | undefined> =>
  Object.fromEntries(Object.entries(include).map(([key, items]) => [key, items === null ? true : new Set(items)]));

/** Appliers report the records they couldn't write in their counts rather than throwing */
const importErrors = (result: Record<string, { errors?: string[] }>): string[] =>
  Object.entries(result).flatMap(([key, counts]) => (counts.errors ?? []).map((error) => `${key}: ${error}`));

/** Answers what stopped `work` as a refusal: it is the user's to read, a folder that holds no pack content, say */
function orRefuse<T>(refuse: CommandScope['refuse'], work: () => T): T {
  try {
    return work();
  } catch (error) {
    throw refuse('refused', errorMessage(error));
  }
}

/**
 * Writes the pack's version of one item over whatever the user made of it, which only something they clicked asks for:
 * taking a newer version they were offered, or having the shipped item back.
 *
 * It is an import of exactly one item — `force`, a selection of that item alone, and a write-only record — which is
 * what makes it structurally incapable of being an apply (`importCompiledContent` refuses `force` beside anything the
 * last apply wrote).
 */
function restoreItem(packId: string, key: string): void {
  const selection = contentKeySelection(key);
  if (!selection) throw new Error(`Can't restore "${key}": it doesn't name an item of a pack's content`);
  const pack = installedPacks().find((installed) => installed.record.id === packId);
  if (!pack?.dir) throw new Error(`Pack "${packId}" isn't installed`);
  // Every other entry is named and given nothing: one the map omits is imported whole, and `force` would write each of
  // its items over whatever the user had made of them
  const include = Object.fromEntries(
    registeredContentKeys(packId).map((entry) => [entry, entry === selection.entryKey ? new Set([selection.label]) : new Set<string>()]),
  );
  if (!(selection.entryKey in include)) {
    throw new Error(`Can't restore ${describeContentKey(key)}: "${packId}" has no content entry "${selection.entryKey}"`);
  }
  const applied = applyRecord();
  const errors = importErrors(
    importCompiledContent({
      compiledDir: path.join(pack.dir, PACK_LAYOUT.contentDir),
      include,
      mode: 'replace-on-collision',
      force: true,
      applied,
      verbose: true,
    }),
  );
  if (errors.length > 0) throw new Error(`Couldn't restore ${describeContentKey(key)}:\n  ${errors.join('\n  ')}`);
  appliedContent.record(packId, { wrote: applied.written });
  // Only an item that was written has been decided: clearing the offer of one that wasn't would stop the user ever
  // being asked again about a version they never received
  if (applied.written.has(key)) appliedContent.resolveOffer(packId, key, { choice: 'taken' });
}

/** The commands over the packs in `registry`, running on `bus`. `refresh` shows whoever follows the packs what one changed */
export function createPacksCommands(registry: PackRegistry, bus: PackBusTarget, refresh: () => void): CommandsFor<PacksAsks> {
  /** Holds `key` until `claims` is disposed, so nothing else changes that pack meanwhile */
  const hold = (key: string, claims: DisposableStack) => {
    const claim = registry.claimPackOperation(key);
    if (!claim) throw new PackBusyError(key);
    claims.use(claim);
  };

  const holding = async <T>(key: string, work: (claims: DisposableStack) => Promise<T>): Promise<T> => {
    using claims = new DisposableStack();
    hold(key, claims);
    return await work(claims);
  };

  /** One change to a pack: what stopped it is answered as a refusal, and the packs are read again however it ended */
  const operation = <A, T>(run: (args: A, scope: CommandScope) => Promise<T>) => ({
    refuses: ['busy', 'refused'] as const,
    async run(args: A, scope: CommandScope): Promise<T> {
      try {
        return await run(args, scope);
      } catch (error) {
        const message = errorMessage(error);
        logger.warn(message);
        throw scope.refuse(error instanceof PackBusyError ? 'busy' : 'refused', message);
      } finally {
        refresh();
      }
    },
  });

  /** What only `apack pack dev` asks for, over the tool socket */
  const development = <A, T>({ run }: { run(args: A, scope: CommandScope): Promise<T> }) => ({
    refuses: ['busy', 'forbidden', 'refused'] as const,
    async run(args: A, scope: CommandScope): Promise<T> {
      const { env } = resolveAppEnvironment();
      if (env !== 'development' && env !== 'test') {
        throw scope.refuse('forbidden', 'Pack development requests are available only in development and test.');
      }
      return await run(args, scope);
    },
  });

  /** Puts a build in place (`put`) and starts it. A problem with one that is in place is answered as a refusal too */
  const place = async (
    did: string,
    put: (options: ReturnType<typeof beginPlacement>['options']) => Promise<InstallResult>,
    { enables = false }: { enables?: boolean } = {},
  ) => {
    const placement = beginPlacement(registry, bus, { enables });
    const { id, name, version } = await put(placement.options);
    placement.start(`${name} ${did}`);
    return { packId: id, version };
  };

  const installFrom = (
    { packSlug, sourceKind, sha256 }: { packSlug: string; sourceKind?: string; sha256?: string },
    admit: (manifest: Readonly<PackManifest>) => void,
  ) =>
    holding(packSlug, (claims) => {
      logger.info(`Install requested: ${packSlug} (source kind: ${sourceKind ?? 'default'})`);
      const updatesFrom = resolveInstallSourceKind(packSlug, sourceKind) === 'github' ? packSlug : undefined;
      return place(
        'was installed',
        (options) =>
          installPack(packSlug, sourceKind, undefined, {
            ...options,
            sha256,
            recordRow: userInstallRow(updatesFrom, 'enable'),
            beforePlace(manifest) {
              options.beforePlace(manifest);
              admit(manifest);
              if (manifest.id !== packSlug) hold(manifest.id, claims);
            },
          }),
        { enables: true },
      );
    });

  /** Where the version of `packId` the app ships is, as long as it is still the one the user was shown */
  const appSource = (packId: string, sourceRevision: string): string => {
    registry.refreshCatalog();
    const { sources, problems } = registry.catalog.getSnapshot().appPackSources;
    const problem = problems.find(({ id }) => id === packId);
    if (problem) throw new Error(`The version of "${packId}" that comes with apack can't be used: ${problem.message}`);
    const source = sources.find(({ id }) => id === packId);
    if (!source) throw new Error(`"${packId}" doesn't come with this version of apack`);
    if (source.sourceRevision !== sourceRevision) {
      throw new Error(`The version of "${packId}" that comes with apack has changed. Try again.`);
    }
    return source.dir;
  };

  const placeAppSource = (
    did: string,
    move: typeof updateShippedPack,
    { packId, sourceRevision }: { packId: string; sourceRevision: string },
    enables?: { enables: boolean },
  ) =>
    holding(packId, () =>
      place(
        did,
        (options) =>
          move(packId, appSource(packId, sourceRevision), resolveAppEnvironment().packsDir, {
            ...options,
            expectedSourceRevision: sourceRevision,
          }),
        enables,
      ),
    );

  const toggle = async (packId: string): Promise<{ enabled: boolean }> => {
    if (!isInstalled(packId)) throw new Error(`"${packId}" isn't installed`);
    const { packsDir } = resolveAppEnvironment();
    const interrupted = interruptedReplacementProblem(path.join(packsDir, packId));
    if (interrupted) throw new Error(interrupted);
    const enabled = !readPackRecord(packId).enabled;
    const [now, before] = enabled ? ['on', 'off'] : ['off', 'on'];
    if (enabled) {
      registry.refreshCatalog(packsDir);
      const pack = registry.catalog.get(packId);
      if (!pack) throw new Error(registry.loadProblem(packId) ?? `"${packId}" isn't installed`);
      registry.catalog.assertFits({ ...pack, enabled });
    }
    const saved = savePackEnabled(packId, enabled);
    if (saved === 'failed') throw new Error(`Couldn't save this choice, so "${packId}" is still turned ${before}`);
    if (enabled) {
      activatePack(registry, packId, bus);
    } else {
      // The choice is made: it shows while the pack's systems stop
      refresh();
      await teardownPack(registry, packId, bus);
    }
    if (saved === 'NOT_DURABLE') throw new Error(`"${packId}" is now turned ${now}, but this choice may not survive a power loss`);
    return { enabled };
  };

  /** Each pack's toggle that has not finished, which the next one of the same pack waits for */
  const toggles = new Map<string, Promise<unknown>>();
  let checking: Promise<unknown> | undefined;

  return {
    install: operation((args) =>
      installFrom(args, ({ id }) => {
        registry.refreshCatalog();
        const { sources, problems } = registry.catalog.getSnapshot().appPackSources;
        if (readPackRecord(id).updatesWith === 'app' || [...sources, ...problems].some((source) => source.id === id)) {
          throw new Error(
            `"${id}" comes with apack. To use your own version, choose “Replace with your own…” in Settings → Installed packs.`,
          );
        }
      }),
    ),

    replace: operation((args) =>
      installFrom(args, ({ id }) => {
        if (id !== args.packId) throw new Error(`This is the pack "${id}", not "${args.packId}"`);
      }),
    ),

    restore: operation(async (args) => {
      if (args.packId === HOST_PACK_ID || !PACK_ID_PATTERN.test(args.packId)) throw new Error(`"${args.packId}" doesn't come with apack`);
      return await placeAppSource('was restored', restoreShippedPack, args, { enables: true });
    }),

    updateFromApp: operation((args) => placeAppSource('was updated', updateShippedPack, args)),

    update: operation(async ({ packId }) => {
      const entry = readPackRecord(packId);
      if (entry.updatesWith === 'app') throw new Error(`"${packId}" is updated with apack`);
      if (!entry.installedFrom) throw new Error(`apack doesn't know where to get updates of "${packId}"`);
      const repository = entry.installedFrom.split('@')[0];
      // The release the update check found (it may be a beta prerelease), or the latest
      const target = entry.availableTag ? `${repository}@${entry.availableTag}` : repository;
      logger.info(`Update requested: ${packId} from ${target}`);
      return await holding(packId, () =>
        place('was updated', (options) =>
          installPackFromGitHub(target, undefined, {
            ...options,
            recordRow(previous) {
              if (previous.updatesWith === 'app' || previous.installedFrom !== entry.installedFrom || previous.enabled !== entry.enabled) {
                throw new Error(`"${packId}" changed while the update was downloading. Check for updates again.`);
              }
              return updatedPackRow(previous);
            },
            beforePlace(manifest) {
              if (manifest.id !== packId) throw new Error(`${target} contains the pack "${manifest.id}", not "${packId}"`);
              options.beforePlace(manifest);
            },
          }),
        ),
      );
    }),

    uninstall: operation(async ({ packId }) => {
      if (packId === HOST_PACK_ID) throw new Error(`"${packId}" is part of apack, so it can't be removed`);
      // The id names the directory the uninstall deletes, so only an installed pack's own is taken
      if (!isInstalled(packId)) throw new Error(`"${packId}" isn't installed`);
      logger.info(`Uninstall requested: ${packId}`);
      await holding(packId, async () => {
        const { packsDir, installedPacksFile } = resolveAppEnvironment();
        const cacheDir = fs.realpathSync(path.join(packsDir, packId));
        let unconfirmed: Error | undefined;
        await uninstallPack(packId, undefined, {
          installedPacksFile,
          onUnconfirmed: (error) => {
            unconfirmed = error;
          },
        });
        await teardownPack(registry, packId, bus);
        clearPackRequireCache(cacheDir);
        if (unconfirmed) throw unconfirmed;
      });
    }),

    toggleEnabled: operation(async ({ packId }, { signal }) => {
      if (packId === HOST_PACK_ID) throw new Error(`"${packId}" is part of apack, so it can't be turned off`);
      while (toggles.has(packId)) {
        await toggles.get(packId);
        signal.throwIfAborted();
      }
      const toggled = holding(packId, () => toggle(packId)).finally(() => toggles.delete(packId));
      toggles.set(
        packId,
        toggled.catch(() => {}),
      );
      return await toggled;
    }),

    refresh: {
      async run() {
        refresh();
      },
    },

    checkForUpdates: {
      async run() {
        checking ??= checkForUpdates({ hostVersion: getAppVersion() }).finally(() => {
          checking = undefined;
        });
        await checking;
        refresh();
      },
    },

    previewContent: {
      refuses: ['refused'],
      run: ({ directory }, { refuse }) => orRefuse(refuse, () => previewPackContent(directory)),
    },

    importContent: {
      refuses: ['refused'],
      async run({ directory, include, mode = 'replace-on-collision' }, { refuse }) {
        // Read first: a directory that can't name its pack fails before anything is imported
        const { packId } = orRefuse(refuse, () => previewPackContent(directory));
        /**
         * **Write-only, which is what makes this an import and not an apply.** The record starts empty, so no verdict
         * here can be reached from what a previous apply wrote: an item the user destroyed is made again, and none is
         * removed for having left the content. Putting a pack's data back is the request, and the modes are the whole
         * of the policy.
         *
         * **Replacing is forced**, since whoever asks for it wants the items as they are in the folder: each is written
         * over the user's changes, over a row of their own with its name, and out of the trash.
         *
         * **What it wrote is recorded**: an import that rewrote fifty entities and recorded nothing would leave the
         * applied content describing the version before it, which the next boot's apply would read as fifty edits by the
         * user. The revision stays where it is, so asking for the data again does not change what counts as changed.
         */
        const applied = applyRecord();
        const result = orRefuse(refuse, () =>
          transact(() => {
            const imported = importCompiledContent({
              compiledDir: directory,
              include: include && toContentSelection(include),
              mode,
              force: mode === 'replace-on-collision',
              applied,
              verbose: true,
            });
            appliedContent.record(packId, { wrote: applied.written });
            return imported;
          }),
        );
        // The running systems read what the import changed
        bus.send({ type: 'PACK_CHANGED', packId });
        return { result, errors: importErrors(result) };
      },
    },

    restoreContentItem: {
      refuses: ['refused'],
      async run({ packId, key }, { refuse }) {
        orRefuse(refuse, () => transact(() => restoreItem(packId, key)));
        bus.send({ type: 'PACK_CHANGED', packId });
      },
    },

    dismissContentOffer: {
      run({ packId, key }) {
        const contentHash = appliedContent.get(packId).items[key]?.offer?.contentHash;
        appliedContent.resolveOffer(packId, key, { choice: 'dismissed', ...(contentHash !== undefined && { contentHash }) });
      },
    },

    // The entity goes and so does its entry, which is what makes the decision final: there is nothing left for a later
    // apply to describe
    deleteContentItem: {
      async run({ packId, key }) {
        transact(() => {
          const { entityType } = appliedContent.get(packId).items[key] ?? {};
          const entity = contentEntity(entityType, key);
          if (entity) untypedWrite(entity.id).destroy();
          appliedContent.resolveOffer(packId, key, { choice: 'deleted' });
        });
        bus.send({ type: 'PACK_CHANGED', packId });
      },
    },

    clientReady: {
      refuses: ['refused'],
      async run({ packId, registrationId }, { refuse }) {
        if (!registry.loadedPacks().some((pack) => pack.registrationId === registrationId && pack.manifest.id === packId)) {
          throw refuse('refused', 'The frontend belongs to an unavailable pack runtime.');
        }
        bus.send({ type: 'PACK_CLIENT_CONNECTED', packId });
      },
    },

    devReload: development(
      operation(async ({ packId }) => {
        if (!PACK_ID_PATTERN.test(packId)) throw new Error(`"${packId}" is not a pack id`);
        await holding(packId, () => reloadPackById(registry, packId, bus));
      }),
    ),

    devInstall: development(
      operation(async ({ root }) => {
        if (root.includes('\0') || !path.isAbsolute(root)) throw new Error('root must be an absolute path');
        return { packId: (await installDevPack(registry, root, bus)).id };
      }),
    ),
  };
}
