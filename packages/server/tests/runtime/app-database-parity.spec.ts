// The running app and a tool opening its data dir (openAppDatabase, which apack db uses) read the same rows and links:
// both open the store through @apackdev/host/database, and the tool reads the installed packs'
// manifests where the app registers their code. Runs the shipped pack's built runtime (npm run build:default-setup).
import { openAppDatabase } from '@apackdev/host/database';
import { transact, untypedCreate, untypedLink, type Ears } from '@apackdev/sdk/ears';
import { describe, expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';
import { installPack } from '../_support/installed-pack.ts';

const dataDir = useDataDir('database-parity', { shipping: true });

/** Installs a pack whose links carry a weight and more. Those of the shipped one carry none */
const installJournal = () =>
  installPack({
    definition: `{
      id: 'journal',
      name: 'Journal',
      features: { journal: defineFeature({ description: 'Keeps a journal', relations: { mentions: relation({ weighted: true }) } }) },
    }`,
  });

/** Every row, those in the trash too, and every link, in a stable order */
function snapshot(ears: Ears) {
  const all = ears.query.allEntities({ includeTrashed: true });
  return {
    rows: all.all().toSorted((a, b) => a.id.localeCompare(b.id)),
    links: all.outEdges(ears.catalog().relations),
  };
}

describe('a data dir opened by the app and by openAppDatabase', () => {
  it('reads the same rows and links', async () => {
    await installJournal();
    // A first run brings the shipped pack's pages once they are read; the user adds one page under another
    const first = await startApp();
    await expect.poll(() => first.data.ears.query.of('Document').count()).toBeGreaterThan(0);
    transact(() => {
      untypedCreate('Document', { id: 'Document-child', title: 'child' });
      untypedCreate('Document', { id: 'Document-parity', title: 'mine' });
      untypedLink('Document-parity', 'mentions', 'Document-child', { weight: 3, info: { why: 'both are new' } });
    });
    await first.stop();

    const app = await startApp();
    const fromApp = snapshot(app.data.ears);
    const names = app.packs.earsNames();
    await app.stop();

    const db = await openAppDatabase({ env: 'test', userDataDir: dataDir, readOnly: true });
    const fromTool = snapshot(db.ears);
    db.close();

    const compared = new Set(fromApp.rows.map(({ entityType }) => entityType));
    expect([...compared]).toEqual(expect.arrayContaining(['AppState', 'Document', 'PageTree']));
    expect(new Set(fromApp.links.map(({ relKind }) => relKind)).size).toBeGreaterThan(1);
    expect(fromApp.links).toContainEqual({
      relKind: 'mentions',
      sourceId: 'Document-parity',
      targetId: 'Document-child',
      weight: 3,
      info: { why: 'both are new' },
    });
    expect(fromTool).toEqual(fromApp);
    // The tool knows the names that the packs declare
    expect(db.schema.earsNames()).toEqual(names);
  });
});

// The tool writes through the schema the app declared, and starts a row with what the packs' manifests say of it, so what it
// creates is the row the app would have made
describe('what the tool writes', () => {
  it('lands where the app reads it, as the row the app would have made', async () => {
    await (await startApp()).stop();
    // With its times, or each would have the ones it was made at
    const page = { createdAt: 1, updatedAt: 1, title: 'the same' };

    const db = await openAppDatabase({ env: 'test', userDataDir: dataDir });
    untypedCreate('Document', { id: 'Document-tool', ...page });
    db.close();

    await using app = await startApp();
    transact(() => untypedCreate('Document', { id: 'Document-app', ...page }));
    /** All of it but what is its own: its id, and its number */
    const rowOf = (id: `Document-${string}`) => ({ ...app.data.ears.get(id), id: undefined, shortCode: undefined });
    expect(rowOf('Document-tool')).toEqual(rowOf('Document-app'));
    expect(rowOf('Document-tool')).toMatchObject({ title: 'the same', content: '', tags: [], favorite: false });
    expect(app.data.ears.getField('Document-tool', 'shortCode')).toMatch(/^DOC-\d+$/);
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
    const names = app.packs.earsNames();
    await app.stop();

    const db = await openAppDatabase({ env: 'test', userDataDir: dataDir, readOnly: true });
    try {
      expect(names.entities).toHaveProperty('Memo');
      expect(db.schema.earsNames()).toEqual(names);
    } finally {
      db.close();
    }
  });
});
