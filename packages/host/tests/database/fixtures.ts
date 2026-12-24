// Data dirs for the database specs: packs installed in them, and a database written through the composition the app uses
import { testPack } from '@apackdev/host/testing';
import { entity, optional, relation, text } from '@apackdev/sdk/define';
import { writeBuild } from '../../src/testing/builds.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { untypedCreate, _bindEars } from '@apackdev/sdk/ears';
import { _appDataPaths } from '@apackdev/sdk/utils';
import { openDatabaseStore } from '../../src/database/open.ts';
import { readInstalledSchema, type DatabaseSchema } from '../../src/database/schema.ts';
import { _appDirOf } from '@apackdev/sdk/env';
import type { PackManifest } from '@apackdev/sdk/framework';

export const tempDirs: string[] = [];

export function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(_appDirOf(dir), { recursive: true });
  tempDirs.push(dir);
  return dir;
}

export function removeTempDirs(): void {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}

function writeJSON(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

/** Rows with a title and nothing else that they have to have */
const titled = entity({ title: optional(text()) });

/** What a pack says of itself that stores these entities */
export const packStoring = (id: string, ...entities: string[]) =>
  testPack({ id, features: { stored: { entities: Object.fromEntries(entities.map((name) => [name, titled])) } } }).manifest;

/** Installs a pack in `userDataDir`: its folder there */
export function installed(userDataDir: string, manifest: PackManifest): string {
  const dir = path.join(context(userDataDir).packsDir, manifest.id);
  writeBuild(dir, manifest);
  return dir;
}

/**
 * A data dir with packs installed: `core` (Note, Trace, `cites`, `starred`), and any others given. One that says whether it is
 * `enabled` has a record that says so.
 */
export function dataDirWithPacks(others: ReadonlyArray<{ id: string; entities: string[]; enabled?: boolean }> = []): string {
  const dir = tempDir('host-database-');
  const core = {
    entities: { Note: titled, Trace: titled },
    relations: { cites: relation() },
    roles: ['starred'],
  };
  installed(dir, testPack({ id: 'core', features: { notes: core } }).manifest);
  for (const { id, entities } of others) installed(dir, packStoring(id, ...entities));
  const recorded = others.filter((pack) => pack.enabled !== undefined);
  if (recorded.length > 0) {
    const { packsDir, installedPacksFile } = context(dir);
    writeJSON(installedPacksFile, {
      packs: recorded.map(({ id, enabled }) => ({
        id,
        name: id,
        version: '1.0.0',
        dir: path.join(packsDir, id),
        enabled,
        installedAt: '',
      })),
    });
  }
  return dir;
}

const context = (userDataDir: string) => ({
  userDataDir,
  packsDir: path.join(_appDirOf(userDataDir), 'packs'),
  installedPacksFile: path.join(_appDirOf(userDataDir), 'installed-packs.json'),
});

/** Writes through a store opened on the data dir, as the app writes (the engine installed meanwhile) */
export async function writeData(userDataDir: string, write: () => void): Promise<void> {
  const paths = _appDataPaths(userDataDir);
  const { database, engine } = openDatabaseStore({
    path: paths.lmdb,
    schema: readInstalledSchema(context(userDataDir)),
  });
  const previous = _bindEars(engine);
  try {
    write();
  } finally {
    _bindEars(previous);
    database.close();
  }
}

/** The names `schema` gives, and the entity types `types` besides: what a spec writing rows of its own types opens with */
export function schemaWith(schema: DatabaseSchema, types: readonly string[]): DatabaseSchema {
  return { ...schema, getRegisteredEntityTypes: () => new Set([...schema.getRegisteredEntityTypes(), ...types]) };
}

/** The database at `dir` and an engine over it, its schema declaring `types` too */
export function openWithTypes(dir: string, types: readonly string[]) {
  return openDatabaseStore({
    path: dir,
    schema: {
      getRegisteredEntityTypes: () => new Set(types),
      getRegisteredRelationKinds: () => new Set(),
      getRegisteredRoles: () => new Set(),
    },
  });
}

export { context as schemaContext, untypedCreate };
