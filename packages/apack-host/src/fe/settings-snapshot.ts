import { assertSettingsTarget } from '../features/settings/authorization.ts';
import { _settingsJsonProblems } from '@apackdev/sdk/framework';
import { FEATURE_ID_PATTERN, PACK_ID_PATTERN, splitRef } from '@apackdev/sdk/ids';
import { hasOwn, isPlainObject } from '@apackdev/sdk/utils/pure';
import type { SettingsSnapshot, SettingsRecovery } from '@apackdev/sdk/types';
import { getIn, isEqual, settingsProblems } from '../features/settings/document.ts';

const revision = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/**
 * Reads a snapshot off the wire: that it is one, that it holds an object of values for every declaration, and that it
 * says of itself when anything changed.
 *
 * **It does not hold the values to their schemas.** The host did, before it sent them, and a schema is held to by
 * compiling it into code, which this window's policy runs none of (`packages/renderer/content-security-policy.ts`).
 */
export function readSettingsSnapshot(value: unknown, previous?: SettingsSnapshot): SettingsSnapshot {
  if (
    _settingsJsonProblems(value).length
    || !isPlainObject(value)
    || typeof value.runId !== 'string'
    || !value.runId
    || !revision(value.revision)
    || !['ready', 'replacing'].includes(value.status as string)
  )
    throw new Error('Invalid settings snapshot');
  const catalog = value.catalog;
  if (
    !isPlainObject(catalog)
    || !revision(catalog.revision)
    || !isPlainObject(catalog.packs)
    || !isPlainObject(catalog.features)
    || !isPlainObject(catalog.dependencies)
  )
    throw new Error('Invalid settings catalog');
  for (const [id, dependencies] of Object.entries(catalog.dependencies)) {
    if (
      !PACK_ID_PATTERN.test(id)
      || !Array.isArray(dependencies)
      || dependencies.some((dependency) => typeof dependency !== 'string' || !PACK_ID_PATTERN.test(dependency))
    ) {
      throw new Error('Invalid settings dependencies');
    }
  }
  for (const [packId, groups] of Object.entries(catalog.packs)) {
    if (
      !PACK_ID_PATTERN.test(packId)
      || !hasOwn(catalog.dependencies, packId)
      || !isPlainObject(groups)
      || Object.keys(groups).some((groupId) => !FEATURE_ID_PATTERN.test(groupId))
    )
      throw new Error('Invalid pack settings catalog');
  }
  for (const ref of Object.keys(catalog.features)) {
    const owner = splitRef(ref);
    if (!owner || !hasOwn(catalog.dependencies, owner.packId)) throw new Error('Invalid feature settings catalog');
  }
  const declared = [
    ['app'],
    ...Object.entries(catalog.packs).flatMap(([packId, groups]) =>
      Object.keys(groups as object).map((groupId) => ['packs', packId, groupId]),
    ),
    ...Object.keys(catalog.features).map((ref) => ['features', ref]),
  ];
  if (settingsProblems(value.values).length || declared.some((path) => !isPlainObject(getIn(value.values, path))))
    throw new Error('Invalid settings values');
  const snapshot = structuredClone(value) as unknown as SettingsSnapshot;
  if (
    previous?.runId === snapshot.runId
    && previous.catalog.revision === snapshot.catalog.revision
    && !isEqual(previous.catalog, snapshot.catalog)
  )
    throw new Error('Settings declarations changed without a catalog revision');
  if (
    previous?.runId === snapshot.runId
    && previous.revision === snapshot.revision
    && previous.catalog.revision === snapshot.catalog.revision
    && (previous.status !== snapshot.status || !isEqual(previous.values, snapshot.values))
  ) {
    throw new Error('Settings changed without a value or catalog revision');
  }
  return snapshot;
}

/** Invalid settings travel as diagnostics, without values that typed readers could mistake for valid data. */
export function readSettingsRecovery(value: unknown): SettingsRecovery {
  if (
    _settingsJsonProblems(value).length
    || !isPlainObject(value)
    || !isPlainObject(value.version)
    || typeof value.version.runId !== 'string'
    || !value.version.runId
    || !revision(value.version.revision)
    || !Array.isArray(value.problems)
  ) {
    throw new Error('Invalid settings recovery response');
  }
  for (const problem of value.problems) {
    if (
      !isPlainObject(problem)
      || typeof problem.message !== 'string'
      || !Array.isArray(problem.path)
      || problem.path.some((part) => typeof part !== 'string')
    )
      throw new Error('Invalid settings recovery problem');
    const target = problem.target;
    if (target !== undefined) assertSettingsTarget(target);
  }
  return structuredClone(value) as unknown as SettingsRecovery;
}
