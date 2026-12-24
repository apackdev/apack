/**
 * Tests verifying that default-setup imports from @apackdev/sdk resolve to the
 * runtime the harness binds.
 */
import { untypedCreate } from '@apackdev/sdk/ears';
import { query, write, create } from '#generated/ears.ts';
import { resetTestData } from '@apackdev/sdk/testing';

/** What every script needs beside its label */
const script = {
  kind: 'action' as const,
  category: 'Mine',
  params: { type: 'object' as const, properties: {} },
  code: 'return 1',
};

describe('Tier 1 — EARS delegates', () => {
  beforeEach(() => resetTestData());

  it('create creates and retrieves an entity', () => {
    const id = untypedCreate('Script', { ...script, label: 'test-action' }).id();
    expect(id).toBeDefined();
    expect(id).toMatch(/^Script-/);

    const label = query.ids(id).pickOne(['label'])?.label;
    expect(label).toBe('test-action');
  });

  it('create numbers a script with its short code', () => {
    const entity = create('Script', { ...script, label: 'SDK Test' }).row();
    expect(entity.id).toMatch(/^Script-/);
    expect(entity.label).toBe('SDK Test');
    expect(entity.shortCode).toMatch(/^SCR-/);
    expect(entity.createdAt).toBeTypeOf('number');
  });

  it('a row by id, by type and by a field reads back', () => {
    const entity = create('Script', { ...script, label: 'Findable', category: 'test' }).row();

    expect(query.ids(entity.id).pickOne()).toBeDefined();
    expect(query('Script').pickAll().length).toBe(1);
    expect(query('Script').where('category', 'test').pickAll().length).toBe(1);
  });

  it('query.withTrashed reaches an entity in the trash, which a plain query does not', () => {
    const entity = create('Script', { ...script, label: 'ToDelete' }).row();
    write(entity.id).trash(5);

    expect(query.ids(entity.id).pickOne()).toBeUndefined();
    expect(query.withTrashed.ids(entity.id).pickOne(['trashedAt'])?.trashedAt).toBe(5);
  });

  it('query.ids(id).exists() answers for existing entities', () => {
    const entity = create('Script', { ...script, label: 'Exists' }).row();
    expect(query.ids(entity.id).exists()).toBe(true);
    expect(query.ids('Script-nonexistent' as any).exists()).toBe(false);
  });
});

describe('Tier 2 — EARS types', () => {
  it('SDK EARS namespace exports its entities and helpers, a relation being none', async () => {
    const { EARS: sdkEARS } = await import('@apackdev/sdk/types');
    expect(sdkEARS.Entity.Document).toBe('Document');
    expect('Relation' in sdkEARS.Entity).toBe(false);
    expect(typeof sdkEARS.AttrKind.Custom).toBe('function');
    expect(sdkEARS.RelKind.CONTAINS).toBe('contains');
  });
});

describe('Tier 3 — System Framework delegates', () => {
  it('packSystem is callable', async () => {
    const { packSystem } = await import('@apackdev/sdk/framework');
    expect(typeof packSystem).toBe('function');
  });

  it('safeEvents is exported', async () => {
    const { safeEvents } = await import('@apackdev/sdk/helpers');
    expect(typeof safeEvents).toBe('function');
  });

  it('the id grammar is exported', async () => {
    const { FEATURE_ID_PATTERN, PACK_ID_PATTERN } = await import('@apackdev/sdk/ids');
    expect(PACK_ID_PATTERN.test('default-setup')).toBe(true);
    expect(FEATURE_ID_PATTERN.test('notes')).toBe(true);
  });
});

describe('Tier 4 — Logger delegate', () => {
  it('createLogger returns a logger with standard methods', async () => {
    const { createLogger } = await import('@apackdev/sdk/logger');
    const logger = createLogger('test-logger');
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.warn).toBe('function');
    expect(typeof logger.error).toBe('function');
  });
});

describe('Tier 6 — Utility delegates', () => {
  it('path utilities are callable', async () => {
    const { createExportDir, ensureDirectoryExists } = await import('@apackdev/sdk/utils');
    expect(typeof createExportDir).toBe('function');
    expect(typeof ensureDirectoryExists).toBe('function');
  });

  // The name is checked, so a pack cannot climb out
  it("this pack's data directory is namespaced to it", async () => {
    const { packDataDir } = await import('@apackdev/sdk/utils');
    const { packId } = await import('#generated/ref.ts');
    expect(packDataDir(packId, 'models-cache')).toMatch(/pack-data[/\\]default-setup[/\\]models-cache$/);
    expect(() => packDataDir(packId, '../..')).toThrow(/isn't a usable data directory name/);
  });

  it('media utilities are callable', async () => {
    const { extractMediaRefs, copyMediaByRef, restoreJsonMediaRefs } = await import('@apackdev/sdk/utils');
    expect(typeof extractMediaRefs).toBe('function');
    expect(typeof copyMediaByRef).toBe('function');
    expect(typeof restoreJsonMediaRefs).toBe('function');
  });

  it('export utilities are callable', async () => {
    const { writeExportJson, stripInternalFields, toSlug } = await import('@apackdev/sdk/utils');
    expect(typeof writeExportJson).toBe('function');
    expect(typeof stripInternalFields).toBe('function');
    expect(typeof toSlug).toBe('function');
  });

  it('randomId is callable', async () => {
    const { randomId } = await import('@apackdev/sdk/utils');
    expect(typeof randomId).toBe('function');
  });

  it('BinaryOperator is accessible', async () => {
    const { BinaryOperator } = await import('@apackdev/sdk/utils');
    expect(BinaryOperator).toBeDefined();
  });
});
