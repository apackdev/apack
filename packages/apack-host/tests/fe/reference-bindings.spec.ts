import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { describe, expect, it, vi } from 'vitest';
import type { NativePackDeclaration, ReferenceDeclarations } from '@apackdev/sdk/framework';
import type { ReferenceBindings } from '@apackdev/sdk/fe/references';
import { frontendBindingProblem } from '../../src/fe/declaration-binding.ts';

function fixture(id = 'notes-pack', name = 'note', category = 'notes') {
  const geometry = [['path', { d: 'M2 6h4' }]] as const;
  const references: ReferenceDeclarations = {
    types: { [name]: { category, icon: 'NotebookText', svgElements: geometry } },
    categories: { [category]: { label: category, icon: 'NotebookText', useItems: 'src/ref.ts#useItems' } },
  };
  const useItems = vi.fn();
  const icon = { render: vi.fn() };
  const bindings: ReferenceBindings = {
    types: { [name]: { category, icon, svgElements: geometry } },
    categories: { [category]: { label: category, icon, useItems } },
  };
  const declaration: NativePackDeclaration = { id, features: { view: { description: 'Feature declaration fixture.', references } } };
  return { declaration, registration: { id, features: { view: { references: bindings } } }, bindings, useItems, icon };
}

describe('frontend reference admission', () => {
  it('accepts complete metadata and bindings without executing providers or views', () => {
    const f = fixture();
    expect(frontendBindingProblem(f.declaration, f.registration)).toBeUndefined();
    const packs = createNativeFrontendTestRegistry([f.declaration]);
    const pending = packs.prepareFixture(f.registration);
    expect(packs.referenceTypes().size).toBe(0);
    pending.commit();
    pending.dispose();
    expect(packs.referenceTypes().get('note')?.binding.icon).toBe(f.icon);
    expect(packs.referenceCategories().get('notes')?.binding.useItems).toBe(f.useItems);
    expect(f.useItems).not.toHaveBeenCalled();
    expect(f.icon.render).not.toHaveBeenCalled();
  });

  it.each([
    [
      'missing type',
      (b: ReferenceBindings) => {
        b.types = {};
      },
      'references.types',
    ],
    [
      'foreign type',
      (b: ReferenceBindings) => {
        b.types.ghost = b.types.note;
      },
      'references.types',
    ],
    [
      'changed category',
      (b: ReferenceBindings) => {
        b.types.note.category = 'other';
      },
      'references.types.note',
    ],
    [
      'changed geometry',
      (b: ReferenceBindings) => {
        b.types.note.svgElements = [['path', { d: 'changed' }]];
      },
      'svgElements',
    ],
    [
      'missing geometry',
      (b: ReferenceBindings) => {
        b.types.note.svgElements = [];
      },
      'svgElements',
    ],
    [
      'invalid icon',
      (b: ReferenceBindings) => {
        b.types.note.icon = null as never;
      },
      'references.types.note',
    ],
    [
      'changed label',
      (b: ReferenceBindings) => {
        b.categories.notes.label = 'Other';
      },
      'references.categories.notes',
    ],
    [
      'invalid provider',
      (b: ReferenceBindings) => {
        b.categories.notes.useItems = {} as never;
      },
      'references.categories.notes',
    ],
    [
      'missing category',
      (b: ReferenceBindings) => {
        b.categories = {};
      },
      'references.categories',
    ],
  ] as const)('refuses %s before settings binding', (_label, change, path) => {
    const f = fixture();
    change(f.bindings);
    const bindSettings = vi.fn();
    const registration = { ...f.registration, bindSettings };
    const packs = createNativeFrontendTestRegistry([f.declaration]);
    expect(frontendBindingProblem(f.declaration, registration)).toContain(path);
    expect(() => packs.registerFixture(registration)).toThrow(path);
    expect(packs.referenceTypes().size).toBe(0);
    expect(bindSettings).not.toHaveBeenCalled();
  });

  it.each(['types', 'categories'])('rejects global %s collisions naming both owners, preserving the accepted pack', (kind) => {
    const first = fixture('first-pack');
    const second = fixture('second-pack', kind === 'types' ? 'note' : 'other', kind === 'categories' ? 'notes' : 'other');
    const packs = createNativeFrontendTestRegistry([first.declaration, second.declaration]);
    packs.registerFixture(first.registration);
    expect(() => packs.registerFixture(second.registration)).toThrow(`Reference ${kind}`);
    expect(() => packs.registerFixture(second.registration)).toThrow('"first-pack/view" and "second-pack/view"');
    expect(packs.referenceTypes().get('note')?.binding.icon).toBe(first.icon);
    expect(packs.hasPackFE('second-pack')).toBe(false);
  });

  it('refuses a conflicting replacement before running its resources and retains incumbent references', () => {
    const packs = createNativeFrontendTestRegistry();
    const first = fixture('first-pack');
    const second = fixture('second-pack', 'other', 'other');
    packs.registerFixture(first.registration);
    packs.registerFixture(second.registration);
    const candidate = fixture('second-pack');
    const bindSettings = vi.fn();
    expect(() => packs.replaceFixture({ ...candidate.registration, bindSettings })).toThrow('Reference types');
    expect(bindSettings).not.toHaveBeenCalled();
    expect(packs.referenceTypes().get('other')?.binding.icon).toBe(second.icon);
    expect(packs.referenceTypes().get('note')?.binding.icon).toBe(first.icon);
  });

  it('retires old keys on replacement and releases keys on removal', () => {
    const packs = createNativeFrontendTestRegistry();
    const first = fixture('first-pack');
    packs.registerFixture(first.registration);
    const replacement = fixture('first-pack', 'other', 'other');
    const prepared = packs.prepareFixture(replacement.registration, undefined, true);
    expect(packs.referenceTypes().has('note')).toBe(true);
    expect(packs.referenceTypes().has('other')).toBe(false);
    prepared.commit();
    prepared.dispose();
    expect(packs.referenceTypes().has('note')).toBe(false);
    expect(packs.referenceCategories().has('notes')).toBe(false);
    expect(packs.referenceTypes().get('other')?.binding.icon).toBe(replacement.icon);
    packs.unregisterPackFE('first-pack');
    expect(packs.referenceTypes().size).toBe(0);
    expect(packs.referenceCategories().size).toBe(0);
    expect(() => packs.registerFixture(fixture('new-pack', 'other', 'other').registration)).not.toThrow();
  });

  it('retains owner and host-supplied identities with stable entries across unrelated changes', () => {
    const packs = createNativeFrontendTestRegistry();
    const first = fixture('first-pack');
    const registration = { ...first.registration, declarationRevision: 'declaration-one' };
    const identity = {
      id: first.declaration.id,
      name: 'Fixture',
      version: '1.0.0',
      manifest: { id: first.declaration.id, features: first.declaration.features, name: 'Fixture', version: '1.0.0' },
      registrationId: 'runtime-one',
      buildRevision: 'a'.repeat(64),
      declarationRevision: 'declaration-one',
    };
    const prepared = packs.preparePackFE({ kind: 'loaded', pack: identity }, registration);
    prepared.commit();
    prepared.dispose();
    const type = packs.referenceTypes().get('note')!;
    const category = packs.referenceCategories().get('notes')!;
    expect(type).toMatchObject({
      featureRef: 'first-pack/view',
      declarationRevision: 'declaration-one',
      registrationId: 'runtime-one',
      buildRevision: 'a'.repeat(64),
    });
    expect(category.featureRef).toBe('first-pack/view');
    identity.registrationId = 'changed caller';
    expect(type.registrationId).toBe('runtime-one');
    packs.registerFixture(fixture('second-pack', 'other', 'other').registration);
    expect(packs.referenceTypes().get('note')).toBe(type);
    expect(packs.referenceCategories().get('notes')).toBe(category);
    expect(Reflect.set(type, 'featureRef', 'other/view')).toBe(false);
    const replacement = fixture('first-pack');
    const next = packs.preparePackFE(
      {
        kind: 'loaded',
        pack: { ...identity, declarationRevision: 'declaration-two', registrationId: 'runtime-two', buildRevision: 'b'.repeat(64) },
      },
      { ...replacement.registration, declarationRevision: 'declaration-two' },
      undefined,
      true,
    );
    next.commit();
    next.dispose();
    expect(packs.referenceTypes().get('note')).not.toBe(type);
    expect(packs.referenceTypes().get('note')?.registrationId).toBe('runtime-two');
    expect(packs.referenceTypes().get('note')?.binding.icon).toBe(replacement.icon);
  });

  it('does not manufacture installed identities for native bindings', () => {
    const f = fixture();
    const packs = createNativeFrontendTestRegistry([f.declaration]);
    packs.registerFixture(f.registration);
    const binding = packs.referenceTypes().get('note')!;
    expect(binding.featureRef).toBe('notes-pack/view');
    expect(binding).not.toHaveProperty('buildRevision');
    expect(binding).not.toHaveProperty('registrationId');
    expect(binding).not.toHaveProperty('declarationRevision');
  });

  it('publishes current lookups once on commit/removal, and never for refusal or disposal', () => {
    const packs = createNativeFrontendTestRegistry();
    const observed: string[][] = [];
    const stop = packs.onChanged(() => observed.push([...packs.referenceTypes().keys()]));
    const first = fixture('first-pack');
    const abandoned = packs.prepareFixture(first.registration);
    abandoned.dispose();
    expect(observed).toEqual([]);
    packs.registerFixture(first.registration);
    expect(observed).toEqual([['note']]);
    expect(() => packs.registerFixture(fixture('second-pack').registration)).toThrow('Reference types');
    expect(observed).toEqual([['note']]);
    packs.unregisterPackFE('first-pack');
    expect(observed).toEqual([['note'], []]);
    stop();
    packs.registerFixture(first.registration);
    expect(observed).toHaveLength(2);
  });

  it('checks the same captured metadata it publishes when authored fields have getters', () => {
    const f = fixture();
    let reads = 0;
    Object.defineProperty(f.bindings.types.note, 'category', { enumerable: true, get: () => (++reads === 1 ? 'notes' : 'changed') });
    const packs = createNativeFrontendTestRegistry([f.declaration]);
    packs.registerFixture(f.registration);
    expect(packs.referenceTypes().get('note')?.binding.category).toBe('notes');
    expect(reads).toBe(1);
  });

  it('captures and freezes metadata so caller/reader mutation cannot change accepted identities', () => {
    const f = fixture();
    const packs = createNativeFrontendTestRegistry();
    packs.registerFixture(f.registration);
    f.bindings.types.note.category = 'changed';
    f.bindings.categories.notes.label = 'Changed';
    const types = packs.referenceTypes();
    expect(types.get('note')?.binding.category).toBe('notes');
    expect(Reflect.set(types.get('note')!.binding, 'category', 'mutated')).toBe(false);
    expect(Reflect.set(types.get('note')!.binding.svgElements[0][1], 'd', 'mutated')).toBe(false);
    expect(packs.referenceCategories().get('notes')?.binding.label).toBe('notes');
    (types as Map<string, unknown>).clear();
    expect(packs.referenceTypes().size).toBe(1);
  });
});
