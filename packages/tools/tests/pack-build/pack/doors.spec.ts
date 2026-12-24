// The typed doors a build writes into `src/__generated__/`. What they are typed as and what they do is proved in the SDK,
// over the small pack in its `tests/generated/mini`: the doors there are the ones written here. After a change to the
// generator, `vitest -u` writes them again.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describePack, frontendModulesOf } from '@apackdev/sdk/framework';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import mini from '../../../../sdk/tests/generated/mini/pack.ts';
import { typedDoors } from '../../../src/pack-build/pack/doors.ts';
import { FRONTEND_ENTRY } from '@apackdev/host/pack-format';
import { frontendModules } from '../../../src/pack-build/pack/frontend.ts';
import { listPack, readPackText } from '../../../src/pack-build/pack/listing.ts';

const miniRoot = path.join(import.meta.dirname, '../../../../sdk/tests/generated/mini');

it('writes the doors whose types and behavior the SDK proves', async () => {
  const modules = frontendModulesOf(mini).map((module) => ({ ...module, file: `${miniRoot}/src/features/${module.at[1]}/feature.ts` }));
  const doors: Record<string, string | undefined> = {
    ...typedDoors(listPack(miniRoot)),
    ...frontendModules(miniRoot, describePack(mini, { version: '1.0.0' }), modules),
    [FRONTEND_ENTRY]: undefined,
  };
  for (const [file, text] of Object.entries(doors)) {
    // The SDK's own specs import its source, which has no package name there
    const inTheSdk = text?.replaceAll(/'@apackdev\/sdk\/(\w+)'/g, "'../../../../../src/$1/index.ts'");
    if (inTheSdk) await expect(inTheSdk).toMatchFileSnapshot(path.join(miniRoot, file));
  }
});

describe('the listing a door is written from', () => {
  let root: string;
  const write = (file: string, text = '') => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-listing-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('is of the features the pack names, with the modules of each that a door reads', () => {
    write('pack.ts', "export default definePack({ name: 'Mine', id: 'my-pack', features: { notes, boards } });");
    write('src/features/notes/feature.ts');
    write('src/features/notes/entities.ts');
    write('src/features/notes/flow-events.ts');
    write('src/features/notes/be/contract.ts');
    write('src/features/boards/feature.ts', "export const boards = defineFeature({ description: 'Boards' });");
    write('src/features/later/feature.ts');
    write('src/features/shared/format.ts');
    expect(listPack(root)).toEqual({
      id: 'my-pack',
      settingsGroups: false,
      workers: [],
      unlisted: ['later'],
      features: [
        { id: 'boards', stores: undefined, settings: false, flowEvents: false, systemContract: false, surfaceContract: false },
        { id: 'notes', stores: 'entities.ts', settings: false, flowEvents: true, systemContract: true, surfaceContract: false },
      ],
    });
  });

  it.each([
    ["defineFeature({ description: 'Notes', entities: { Note } })", 'feature.ts'],
    ["defineFeature({ description: 'Notes', relations })", 'feature.ts'],
    ['defineFeature({ ...shared })', 'feature.ts'],
    ['defineFeature(shared)', 'feature.ts'],
    ["defineFeature({ description: 'Notes', views: { all: () => [] }, attention() {} })", undefined],
  ])('knows from its text whether a feature stores anything: %s', (definition, stores) => {
    write('pack.ts', "export default definePack({ id: 'my-pack', features: { notes } });");
    write('src/features/notes/feature.ts', `export const notes = ${definition};`);
    expect(listPack(root).features[0].stores).toBe(stores);
    const door = typedDoors(listPack(root))['src/__generated__/ears.ts'];
    expect(door.includes('features/notes')).toBe(stores !== undefined);
  });

  it('has the workers the pack names, which are a door of their own', () => {
    write(
      'pack.ts',
      "export default definePack({ id: 'my-pack', features: {}, build: { workers: { count: './count.ts', 'sort': './sort.ts' } } });",
    );
    expect(listPack(root).workers).toEqual(['count', 'sort']);
    expect(typedDoors(listPack(root))['src/__generated__/workers.ts']).toContain("WorkerName = 'count' | 'sort'");
    write('pack.ts', "export default definePack({ id: 'my-pack', features: {} });");
    expect(typedDoors(listPack(root))).not.toHaveProperty('src/__generated__/workers.ts');
  });

  it('comes from a text that also says what a tool has to know of a pack that may not run', () => {
    write(
      'pack.ts',
      `export default definePack({
        id: 'my-pack',
        hostVersion: '>=0.4.0',
        features: {},
        build: { bundleUi: true },
        checks: { allow: ['backend-console'] },
      });`,
    );
    const said = { hostVersion: '>=0.4.0', bundleUi: true, allowedChecks: ['backend-console'] };
    expect(readPackText(root)).toEqual({ id: 'my-pack', features: [], workers: [], ...said });
    write('pack.ts', "export default definePack({ id: 'my-pack', features: {} });");
    expect(readPackText(root)).toEqual({ id: 'my-pack', features: [], workers: [], bundleUi: false, allowedChecks: [] });
  });

  it('is of a pack with no feature yet', () => {
    write('pack.ts', "export default definePack({ id: 'my-pack', features: {} });");
    expect(listPack(root).features).toEqual([]);
    expect(Object.values(typedDoors(listPack(root))).join('')).not.toContain('undefined');
  });

  it('is of a pack that stores nothing and has no flow events, and whose compiler may refuse a type that nothing uses', () => {
    write('pack.ts', "export default definePack({ id: 'my-pack', features: { notes } });");
    write('src/features/notes/feature.ts', "export const notes = defineFeature({ description: 'Notes' });");
    const doors = typedDoors(listPack(root));
    const events = doors['src/__generated__/events.ts'];
    expect(events).toContain('interface FlowEvents {}');
    expect(events).toContain("import type { PackSends } from '@apackdev/sdk/generated';");
    expect(doors['src/__generated__/ears.ts']).toContain("import type { PackEars, SchemaOf } from '@apackdev/sdk/generated';");
  });

  it.each([
    ["{ id: 'mine', features: { 'my-notes': notes } }", '"my-notes"'],
    ['{ id, features: {} }', 'the id written out'],
    ["{ id: 'mine', features }", 'one by one'],
    ["{ id: 'mine', features: { ...more } }", 'one by one'],
  ])('says what no pack can be: %s', (definition, problem) => {
    write('pack.ts', `export default definePack(${definition});`);
    expect(() => listPack(root)).toThrow(problem);
  });
});
