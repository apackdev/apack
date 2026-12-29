// `services.appData` over the app that is running: its backups, what an import brings back, and the reset.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { appState } from '@apackdev/host/app-state';
import { testPack } from '@apackdev/host/testing';
import { entity, text } from '@apackdev/sdk/define';
import { transact, untypedCreate, untypedQuery, untypedUpsert } from '@apackdev/sdk/ears';
import { UnknownBackupDatabasesError } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { createEarsEngine } from '@elmdb/ears';
import { openDatabase } from '@elmdb/ears/database';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';

/** The app version the migrations read, when a test sets one; the bound app's otherwise */
const version = vi.hoisted(() => ({ current: undefined as string | undefined }));
vi.mock('@apackdev/sdk/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apackdev/sdk/utils')>();
  return { ...actual, getAppVersion: () => version.current ?? actual.getAppVersion() };
});

useDataDir('host-data-services');
const app = await startApp();
afterAll(() => app.stop());
const {
  data: { engine },
  packs,
  services,
} = app;
const { settings: settingsAdmin } = services;

describe('services.appData', () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('finds the backup in a folder, and says why there is none', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-backup-'));
    dirs.push(dir);
    expect(await services.appData.inspectBackup(dir)).toEqual({ problem: `No backup found in this folder: ${dir}` });

    version.current = '0.4.1';
    try {
      const backup = await services.appData.exportBackup(dir, { name: 'probe' });
      expect(backup).toBe(path.join(dir, 'probe'));
      expect(await services.appData.inspectBackup(backup)).toEqual({
        found: {
          timestamp: expect.any(Number),
          appVersion: '0.4.1',
          parts: ['database'],
          missing: [],
          unknownDatabases: [],
          size: expect.any(Number),
        },
      });
      const metadata = JSON.parse(fs.readFileSync(path.join(backup, 'metadata.json'), 'utf-8'));
      expect(metadata).toMatchObject({ appVersion: '0.4.1', storageFormats: { database: 'elmdb/1' } });
    } finally {
      version.current = undefined;
    }
  });

  it("refuses a backup holding a store this app doesn't have, then imports it without that store when told to", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-unknown-db-backup-'));
    dirs.push(dir);
    const backup = await services.appData.exportBackup(dir, { name: 'unknown' });
    const metadataPath = path.join(backup, 'metadata.json');
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
    fs.writeFileSync(metadataPath, JSON.stringify({ ...metadata, databases: ['database', 'unknownStore'] }));
    fs.mkdirSync(path.join(backup, 'unknownStore'));
    transact(() => untypedCreate('SavedQuery', { id: 'SavedQuery-kept', name: 'still here', kind: 'query', code: '' }));

    // A partial restore of a backup a newer apack made would cost the user their data to learn that
    const refused = services.appData.importBackup(backup);
    await expect(refused).rejects.toThrow("The backup holds data this apack doesn't have: unknownStore");
    await expect(refused).rejects.toThrow(UnknownBackupDatabasesError);
    expect(untypedQuery.ids('SavedQuery-kept').first(['name'])).toMatchObject({ name: 'still here' });

    // The app asks the user first, and imports it without that store when they say to
    expect(await services.appData.importBackup(backup, { skipUnknownDatabases: true })).toEqual({
      parts: ['database'],
      missing: [],
      unknownEntityTypes: [],
    });
    expect(untypedQuery.ids('SavedQuery-kept').first(['name'])).toBeNull();
  });

  it('restores current preferences, onboarding completion and unavailable feature overrides', async () => {
    version.current = '0.4.0';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-current-backup-'));
    dirs.push(dir);
    engine.admin.clear();
    const settings = {
      app: {
        personal: { name: 'Ada', phoneNumber: '123' },
        projects: [{ name: 'Restored', directories: ['/second', '/first'], color: 'blue' }],
      },
      features: { 'removed/feature': { retained: true } },
    };
    transact(() => {
      appState.update({ hasOnboarded: true, version: '0.4.0' });
      untypedUpsert('Settings', { id: 'Settings-app', data: settings });
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const backup = await services.appData.exportBackup(dir, { name: 'current' });

    try {
      transact(() => {
        appState.update({ hasOnboarded: false });
        settingsAdmin.resetAll();
      });
      await services.appData.importBackup(backup);
      expect(services.onboarding.isComplete()).toBe(true);
      expect(appState.get().version).toBe('0.4.0');
      expect(settingsAdmin.getOverrides()).toEqual(settings);
      transact(() => settingsAdmin.set({ kind: 'app' }, ['personal', 'name'], 'Edited after restore'));
      expect(settingsAdmin.get<{ personal: { name: string } }>({ kind: 'app' }).personal.name).toBe('Edited after restore');
      expect(settingsAdmin.getOverrides().features).toEqual(settings.features);
      await services.appData.importBackup(backup);
      expect(settingsAdmin.getOverrides()).toEqual(settings);
      expect(services.onboarding.isComplete()).toBe(true);
    } finally {
      version.current = undefined;
    }
  });

  it('reports rows of a type no installed pack declares, and keeps them', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-gone-pack-backup-'));
    dirs.push(dir);
    // Backed up while the pack that stores bookmarks was installed
    const Tag = entity({ name: text() });
    packs.registerPack(
      testPack({ id: 'bookmarks', name: 'Bookmarks', features: { kept: { entities: { Bookmark: entity({ url: text() }), Tag } } } }),
    );
    const bookmark = transact(() => {
      untypedCreate('Tag', { name: 'reading' });
      return untypedCreate('Bookmark', { url: 'https://example.com' });
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const backup = await services.appData.exportBackup(dir, { name: 'with-pack' });
    packs.unregisterPack('bookmarks');
    // Still installed, so its rows are not reported: only what nothing declares is
    packs.registerPack(testPack({ id: 'tags', features: { kept: { entities: { Tag } } } }));

    try {
      // Restored without the other pack: the rows come back, and the app is told so it can say why nothing shows them
      const result = await services.appData.importBackup(backup);
      expect(result.unknownEntityTypes).toContainEqual({ type: 'Bookmark', count: 1, pack: 'Bookmarks' });
      expect(result.unknownEntityTypes.map(({ type }) => type)).not.toContain('Tag');
      expect(untypedQuery.ids(bookmark).first(['url'])).toMatchObject({ url: 'https://example.com' });
    } finally {
      packs.unregisterPack('tags');
    }
  });

  it.each([{ app: { projects: 'invalid' } }, { general: { personal: { name: 'obsolete address' } } }, null])(
    'refuses invalid backup settings before clearing live memory or entering replacement, and says so of the backup before',
    async (data) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-invalid-settings-'));
      dirs.push(dir);
      // The app refuses to commit such settings, so they are written into the backup
      const backup = await services.appData.exportBackup(dir, { name: 'invalid' });
      const copy = createEarsEngine({ database: openDatabase({ path: path.join(backup, 'database') }) });
      const now = Date.now();
      copy.upsert('Settings', { id: 'Settings-app', data, createdAt: now, updatedAt: now });
      copy.admin.close();
      transact(() => settingsAdmin.set({ kind: 'app' }, ['personal', 'name'], 'Keep live'));
      const before = settingsAdmin.getSnapshot();
      const heard: string[] = [];
      const off = settingsAdmin.onChange((change) => heard.push(change));
      try {
        const refused = await services.appData.importBackup(backup).then(() => 'nothing', errorMessage);
        expect(await services.appData.inspectBackup(backup)).toEqual({ problem: refused });
        expect(settingsAdmin.getSnapshot()).toEqual(before);
        expect(heard).toEqual([]);
      } finally {
        off();
      }
    },
  );

  it('leaves a store as it is that a backup lists and holds nothing for, and says which', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-empty-db-backup-'));
    dirs.push(dir);
    const { id } = services.runHistory.start({ kind: 'flow', label: 'Before the import' });
    const backup = await services.appData.exportBackup(dir, { name: 'sparse', withRunHistory: true });
    fs.rmSync(path.join(backup, 'runHistory'), { recursive: true, force: true });

    expect(await services.appData.importBackup(backup)).toMatchObject({ parts: ['database'], missing: ['runHistory'] });
    expect(services.runHistory.get(id)).toMatchObject({ label: 'Before the import' });
  });

  it('brings back the run history a backup holds, with what was running then stopped', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-history-backup-'));
    dirs.push(dir);
    const { id } = services.runHistory.start({ kind: 'flow', label: 'Running at the backup' });
    const backup = await services.appData.exportBackup(dir, { name: 'history', withRunHistory: true });
    services.runHistory.update(id, { label: 'Changed since' });

    await services.appData.importBackup(backup);

    expect(services.runHistory.get(id)).toMatchObject({ label: 'Running at the backup', status: 'stopped' });
  });

  it('rejects an import of a directory that is not a backup', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-data-not-backup-'));
    dirs.push(dir);
    await expect(services.appData.importBackup(dir)).rejects.toThrow(`No backup found in this folder: ${dir}`);
  });
});

describe('a reset', () => {
  it('empties the run history with the database', async () => {
    const { id } = services.runHistory.start({ kind: 'flow', label: 'Before the reset' });

    await services.appData.reset();

    expect(services.runHistory.get(id)).toBeUndefined();
  });
});
