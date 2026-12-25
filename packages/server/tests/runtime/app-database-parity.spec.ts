// The running app and a tool opening its data dir (openAppDatabase, which apack db uses) read the same entities,
// relations and roles: both open the store through @apackdev/host/database, and the tool reads the installed packs'
// manifests where the app registers their code. Runs the shipped pack's built runtime (npm run build:default-setup).
import { openAppDatabase } from '@apackdev/host/database';
import { transact, untypedCreate } from '@apackdev/sdk/ears';
import type { Ears } from '@elmdb/ears';
import { describe, expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';
import { installPack } from '../_support/installed-pack.ts';

const dataDir = useDataDir('database-parity', { shipping: true });

/** Installs a pack that declares a role. The shipped one declares none */
const installJournal = () =>
  installPack({
    definition: `{
      id: 'journal',
      name: 'Journal',
      features: { journal: defineFeature({ description: 'Keeps a journal', roles: ['daily'] }) },
    }`,
  });

/** Every entity with its attributes and roles, and every relation, in a stable order */
function snapshot(ears: Ears) {
  // Every entity, the trash included, and every relation's row
  const ids = [...ears.query.withTrashed.all().ids(), ...ears.findRelations().map((r) => r.id)].sort();
  return {
    entities: ids.map((id) => ({ id, attributes: ears.getRow(id), roles: [...ears.getRoles(id)].sort() })),
    relations: ears
      .findRelations()
      .map(({ id, kind, source, target, info }) => ({ id, kind, source, target, info }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

describe('a data dir opened by the app and by openAppDatabase', () => {
  it('reads the same entities, relations and roles', async () => {
    await installJournal();
    // A first run brings the shipped pack's pages once they are read; the user adds a page with a role and a relation
    const first = await startApp();
    await expect.poll(() => first.engine.query('Document').count()).toBeGreaterThan(0);
    transact(() => {
      untypedCreate('Document', { id: 'Document-child', title: 'child' });
      untypedCreate('Document', { id: 'Document-parity', title: 'mine' }).grant('daily').link('has_page', 'Document-child');
    });
    await first.stop();

    const app = await startApp();
    const fromApp = snapshot(app.engine);
    const types = app.packs.getRegisteredEntityTypes();
    await app.stop();

    const db = await openAppDatabase({ env: 'test', userDataDir: dataDir, readOnly: true });
    const fromTool = snapshot(db.ears);
    db.close();

    const compared = new Set(fromApp.entities.map(({ attributes }) => attributes?.entityType));
    expect([...compared]).toEqual(expect.arrayContaining(['AppState', 'Document', 'PageTree']));
    expect(fromApp.relations.length).toBeGreaterThan(0);
    expect(fromApp.entities.some(({ roles }) => roles.length > 0)).toBe(true);
    expect(fromApp.entities.find(({ id }) => id === 'Document-parity')).toMatchObject({ roles: ['daily'] });
    expect(fromTool).toEqual(fromApp);
    // The tool knows the shipped pack's entity types
    expect(db.schema.getRegisteredEntityTypes()).toEqual(types);
  });
});

// The tool writes through the schema the app declared, and starts a row with what the packs' manifests say of it, so what it
// creates is the row the app would have made
describe('what the tool writes', () => {
  it('lands where the app reads it, as the row the app would have made', async () => {
    await installJournal();
    await (await startApp()).stop();
    // With its times, or each would have the ones it was made at
    const page = { createdAt: 1, updatedAt: 1, title: 'the same' };

    const db = await openAppDatabase({ env: 'test', userDataDir: dataDir });
    untypedCreate('Document', { id: 'Document-tool', ...page }).grant('daily');
    db.close();

    await using app = await startApp();
    transact(() => {
      untypedCreate('Document', { id: 'Document-app', ...page }).grant('daily');
    });
    /** All of it but what is its own: its id, and its number */
    const rowOf = (id: `Document-${string}`) => ({ ...app.engine.getRow(id), id: undefined, shortCode: undefined });
    expect(rowOf('Document-tool')).toEqual(rowOf('Document-app'));
    expect(rowOf('Document-tool')).toMatchObject({ title: 'the same', content: '', tags: [], favorite: false });
    expect(app.engine.getRow('Document-tool')?.shortCode).toMatch(/^DOC-\d+$/);
    expect([...app.engine.getRoles('Document-tool')]).toEqual(['daily']);
  });
});

// The tool takes the entity types of every installed pack, not only the shipped ones: an external pack's rows are
// its user's data like any other
describe('an installed external pack', () => {
  it("is in the entity types the tool reconstructs, as it is in the app's registry", async () => {
    await installPack({
      definition: `{
        id: 'memo-pack',
        name: 'Memos',
        features: { memos: defineFeature({ description: 'Keeps memos', entities: { Memo: entity({ title: text() }) } }) },
      }`,
    });

    const app = await startApp();
    const types = [...app.packs.getRegisteredEntityTypes()];
    await app.stop();

    const db = await openAppDatabase({ env: 'test', userDataDir: dataDir, readOnly: true });
    try {
      expect(types).toContain('Memo');
      expect(db.schema.getRegisteredEntityTypes()).toEqual(new Set(types));
      expect(db.schema.entities.Memo).toBe('Memo');
    } finally {
      db.close();
    }
  });
});
