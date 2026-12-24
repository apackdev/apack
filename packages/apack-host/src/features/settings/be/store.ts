import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createLogger } from '@apackdev/sdk/logger';
// One host writer composes declarations beneath explicit choices for every preference owner.
import type { Ears } from '@elmdb/ears';
import type { EARS } from '@apackdev/sdk';
import { _afterUnitCommit } from '@apackdev/sdk/ears';
import { _settingsJsonProblems, type SettingsCatalog } from '@apackdev/sdk/framework';
import { deepMerge, isEqual, isPlainObject } from '@apackdev/sdk/utils/pure';
import {
  settingsTargetPath,
  type SettingsDocument,
  type SettingsOverrides,
  type SettingsTarget,
  type SettingsSnapshot,
  type SettingsRecovery,
  type SettingsRecoveryRequest,
  type SettingsWriteCondition,
} from '@apackdev/sdk/types';
import type { SettingsChange } from '@apackdev/sdk/services';
import { getIn, removeIn, SettingsRefusedError, setIn } from '../document.ts';
import { assertSettingsTarget, settingsDefinition } from '../target.ts';
import { compileSettingsCatalog } from '../validation.ts';
export type { SettingsChange, SettingsDocument };

export const SETTINGS_ENTITY = 'Settings';
const SETTINGS_ID = `${SETTINGS_ENTITY}-app` as EARS.EntityId;
const logger = createLogger('settings');
export interface SettingsStoreOptions {
  /** The owning engine; test harnesses resolve the current engine after a reset. */
  ears: () => Pick<Ears, 'query' | 'upsert'>;
  catalog: () => SettingsCatalog;
  /** Omit only for a fixed catalog, such as a one-shot validator. */
  onCatalogChanged?: (listener: () => void) => () => void;
}
export type SettingsStore = ReturnType<typeof createSettingsStore>;

export function createSettingsStore({ ears, catalog, onCatalogChanged }: SettingsStoreOptions) {
  const listeners = new Set<(change: SettingsChange) => void>();
  let replacingData = 0;
  let recovering = false;
  const replacement = new AsyncLocalStorage<{ active: boolean }>();
  let replacementSnapshot: Pick<SettingsSnapshot, 'values' | 'catalog'> | undefined;
  const runId = randomUUID();
  let revision = 0;
  let atRevision = -1;
  let validation: ReturnType<typeof compileSettingsCatalog>;
  /** The row as whoever follows settings last knew it, from the first read on: `adoptStored` tells of a change and only of one */
  let adopted: unknown;

  function declarations(): SettingsCatalog {
    const definitions = catalog();
    if (definitions.revision !== atRevision) {
      validation = compileSettingsCatalog(definitions);
      atRevision = definitions.revision;
    }
    return definitions;
  }

  function defaults(): SettingsDocument {
    declarations();
    return validation.defaults;
  }
  function rawStored(): unknown {
    const row = ears().query.ids(SETTINGS_ID).pickOne(['data']);
    if (row === undefined) return {};
    return structuredClone(row.data);
  }
  function stored(): SettingsOverrides {
    const value = rawStored();
    if (!isPlainObject(value)) throw new SettingsRefusedError(['Stored settings must be a JSON object']);
    return value as SettingsOverrides;
  }
  /** What readers are shown while the data is replaced: the effective settings, or the defaults over a row they refuse */
  function publishable(): SettingsDocument {
    try {
      return effective();
    } catch (error) {
      if (!(error instanceof SettingsRefusedError)) throw error;
      return structuredClone(defaults());
    }
  }
  function effective(): SettingsDocument {
    if (recovering) throw new SettingsRefusedError(['Settings require recovery. Reset the invalid values and restart.']);
    const base = defaults();
    const overrides = stored();
    validation.validate(overrides);
    adopted ??= structuredClone(overrides);
    return structuredClone(deepMerge(base, overrides)) as SettingsDocument;
  }
  /**
   * In recovery the stored row is invalid, and only `recover()` may change it. While the app's data is replaced, only the
   * replacement writes: anyone else's change would be lost with the data, or taken for one the new data came with.
   */
  function assertWritable(): void {
    if (recovering) throw new SettingsRefusedError(['Settings require recovery. Reset the invalid values and restart.']);
    if (replacingData && !replacement.getStore()?.active)
      throw new SettingsRefusedError(['App data is being replaced. Change the settings once it has finished.']);
  }
  function getRecovery(): SettingsRecovery | undefined {
    if (!recovering) return undefined;
    declarations();
    return { version: { runId, revision }, problems: validation.inspect(rawStored()) };
  }
  const tell = (change: SettingsChange) => {
    for (const listener of listeners) {
      try {
        listener(change);
      } catch (error) {
        logger.error('Settings subscriber failed', error instanceof Error ? error : new Error(String(error)));
      }
    }
  };
  function assertDeclared(target: SettingsTarget): void {
    if (!settingsDefinition(declarations(), target)) throw new SettingsRefusedError(['This settings definition is unavailable']);
  }

  function checkPath(path: readonly string[]): void {
    if (!Array.isArray(path) || path.some((key) => typeof key !== 'string'))
      throw new SettingsRefusedError(['Settings paths contain strings']);
  }

  function compare(condition: SettingsWriteCondition | undefined, value: unknown): void {
    if (condition === undefined) return;
    if (
      _settingsJsonProblems(condition).length
      || !isPlainObject(condition)
      || typeof condition.runId !== 'string'
      || !isPlainObject(condition.expected)
      || typeof condition.expected.exists !== 'boolean'
    )
      throw new SettingsRefusedError(['Invalid settings write comparison']);
    if (
      condition.runId !== runId
      || condition.expected.exists !== (value !== undefined)
      || (condition.expected.exists && !isEqual(value, condition.expected.value))
    ) {
      throw new SettingsRefusedError(['This setting changed since editing began. Review the current value before saving.']);
    }
  }

  function write(next: unknown): void {
    declarations();
    validation.validate(next, rawStored());
    const database = ears();
    const committed = structuredClone(next);
    const previousAdopted = adopted;
    const previousRevision = revision;
    database.upsert(SETTINGS_ENTITY, { id: SETTINGS_ID, data: structuredClone(committed) });
    adopted = committed;
    revision++;
    _afterUnitCommit(
      database,
      () => tell('written'),
      () => {
        adopted = previousAdopted;
        revision = previousRevision;
      },
    );
  }

  return {
    getAll: effective,
    enterRecovery: () => {
      recovering = true;
    },
    /**
     * Takes a stored row another process wrote, telling subscribers as for any write if it changed anything. What a tool
     * writes is checked as it commits (`refuseInvalidSettings`), so a row that fails here came past every writer this
     * repo has: it is reported, reads refuse it, and the next boot offers recovery.
     */
    adoptStored(): void {
      if (recovering || replacingData) return;
      declarations();
      const raw = rawStored();
      const problems = validation.inspect(raw);
      if (problems.length > 0) {
        // Nothing to tell anyone: reads refuse it, so what they were shown stands until a restart offers recovery
        logger.error(
          `The stored settings are invalid, and the next start offers to recover them: ${problems.map((problem) => problem.message).join('; ')}`,
        );
        return;
      }
      if (adopted === undefined || isEqual(raw, adopted)) {
        adopted = raw;
        return;
      }
      adopted = raw;
      revision++;
      tell('written');
    },
    getRecovery,
    recover(request: SettingsRecoveryRequest): void {
      if (replacingData) throw new SettingsRefusedError(['App data is being replaced. Repair the settings once it has finished.']);
      const current = getRecovery();
      if (
        !current?.problems.length
        || !isPlainObject(request)
        || _settingsJsonProblems(request).length
        || !isEqual(request.version, current.version)
      ) {
        throw new SettingsRefusedError(['Settings changed. Review the current problems before resetting.']);
      }
      if (request.reset === 'all') {
        write({});
        return;
      }
      if (!Array.isArray(request.reset) || !request.reset.length || current.problems.some((problem) => !problem.target)) {
        throw new SettingsRefusedError(['Select affected settings groups, or reset all preferences for a malformed document.']);
      }
      const affected = new Set(current.problems.map((problem) => JSON.stringify(settingsTargetPath(problem.target!))));
      let next = rawStored();
      for (const target of request.reset) {
        assertSettingsTarget(target);
        if (!affected.has(JSON.stringify(settingsTargetPath(target))))
          throw new SettingsRefusedError(['Only affected settings groups can be reset during recovery.']);
        next = removeIn(next, settingsTargetPath(target));
      }
      write(next);
    },
    /** Validates the pending `Settings-app` row before commit so raw console/tool transactions cannot corrupt settings. */
    assertValidStoredRow(): void {
      declarations();
      const problems = validation.inspect(rawStored());
      if (problems.length > 0) throw new SettingsRefusedError(problems.map((problem) => problem.message));
    },
    getSnapshot(): SettingsSnapshot {
      const published = replacementSnapshot ?? { values: effective(), catalog: declarations() };
      return { runId, revision, status: replacingData ? 'replacing' : 'ready', ...structuredClone(published) };
    },
    getOverrides: stored,
    get<T = unknown>(target: SettingsTarget): T {
      assertDeclared(target);
      return getIn(effective(), settingsTargetPath(target)) as T;
    },
    set(target: SettingsTarget, path: readonly string[], value: unknown, condition?: SettingsWriteCondition): void {
      assertDeclared(target);
      assertWritable();
      checkPath(path);
      if (condition) compare(condition, getIn(effective(), [...settingsTargetPath(target), ...path]));
      write(setIn(stored(), [...settingsTargetPath(target), ...path], value));
    },
    /** Works for settings nothing declares any more too: an uninstalled pack's leftovers */
    reset(target: SettingsTarget, path: readonly string[] = []): void {
      assertSettingsTarget(target);
      assertWritable();
      checkPath(path);
      const before = stored();
      const next = removeIn(before, [...settingsTargetPath(target), ...path]);
      if (next !== before) write(next);
    },
    replaceAll(next: unknown, condition?: SettingsWriteCondition): void {
      assertWritable();
      declarations();
      if (condition) compare(condition, effective());
      validation.validateEffective(next);
      write(next);
    },
    resetAll: () => {
      assertWritable();
      write({});
    },
    onChange(listener: (change: SettingsChange) => void): () => void {
      listeners.add(listener);
      const stopCatalog = onCatalogChanged?.(() => listener('written'));
      return () => {
        listeners.delete(listener);
        stopCatalog?.();
      };
    },
    async whileReplacingData<T>(replace: () => Promise<T>): Promise<T> {
      // Database hydration bypasses the writer. Readers retain the published view until replacement settles.
      if (replacingData === 0) replacementSnapshot = { values: publishable(), catalog: declarations() };
      if (replacingData++ === 0) {
        revision++;
        tell('replacing');
      }
      // Host-owned initialization/migrations may write; unrelated async callers still wait.
      const scope = { active: true };
      try {
        return await replacement.run(scope, replace);
      } finally {
        scope.active = false;
        if (--replacingData === 0) {
          replacementSnapshot = undefined;
          revision++;
          tell('replaced');
        }
      }
    },
  };
}
