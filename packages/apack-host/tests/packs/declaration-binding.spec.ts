import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { expect, it } from 'vitest';
import { ManifestSchema } from '@apackdev/pack-format';
import { backendBindingProblem } from '../../src/packs/declaration-binding.ts';

const manifest = ManifestSchema.parse({
  id: 'example',
  name: 'Example',
  version: '1.0.0',
  features: {
    notes: {
      description: 'Feature declaration fixture.',
      designation: 'notes',
      system: { entry: 'system.ts' },
      surface: { label: 'Fixture', state: 'surface.ts', defaultVisible: false },
      services: { notes: 'notes.ts#notes' },
      repositories: { noteQueries: 'notes.ts#queries' },
    },
    preferences: { description: 'Feature declaration fixture.', commands: 'preferences.ts#commands' },
  },
  extensions: { services: { shared: 'shared.ts#shared' } },
});

function binding() {
  return {
    features: {
      notes: { designation: 'notes', system: { machine: {}, receives: [] }, surface: { receives: [] }, services: ['notes'] },
      preferences: { commands: { rename: { run: (): void => {} } } },
    },
    services: { notes: {}, shared: {} },
    repositories: { noteQueries: {} },
  };
}

it('accepts exactly declared identities independently of registration order', () => {
  const registration = binding();
  registration.services = { shared: {}, notes: {} };
  expect(
    backendBindingProblem(manifest, registration, { notes: { system: { incoming: [], outgoing: [] }, surface: { receives: [] } } }),
  ).toBeUndefined();
});

it.each([
  ['extra feature', (value: ReturnType<typeof binding>) => Object.assign(value.features, { ghost: {} }), 'features'],
  ['missing feature', (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.features, 'preferences'), 'features'],
  [
    'role',
    (value: ReturnType<typeof binding>) => {
      value.features.notes.designation = 'other';
    },
    'features.notes.designation',
  ],
  ['system', (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.features.notes, 'system'), 'features.notes.system'],
  ['surface', (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.features.notes, 'surface'), 'features.notes.surface'],
  [
    'feature service',
    (value: ReturnType<typeof binding>) => {
      value.features.notes.services = ['shared'];
    },
    'features.notes.services',
  ],
  [
    'duplicate feature service',
    (value: ReturnType<typeof binding>) => {
      value.features.notes.services = ['notes', 'notes'];
    },
    'features.notes.services',
  ],
  [
    'set of commands',
    (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.features.preferences, 'commands'),
    'features.preferences.commands',
  ],
  [
    'command that runs nothing',
    (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.features.preferences.commands.rename, 'run'),
    'features.preferences.commands',
  ],
  ['extra service', (value: ReturnType<typeof binding>) => Object.assign(value.services, { ghost: {} }), 'services'],
  ['missing service', (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.services, 'shared'), 'services'],
  ['extra repository', (value: ReturnType<typeof binding>) => Object.assign(value.repositories, { ghost: {} }), 'repositories'],
  ['missing repository', (value: ReturnType<typeof binding>) => Reflect.deleteProperty(value.repositories, 'noteQueries'), 'repositories'],
] as const)('refuses a mismatched %s and identifies the owner and contribution', (_name, change, path) => {
  const registration = binding();
  change(registration);
  expect(
    backendBindingProblem(manifest, registration, { notes: { system: { incoming: [], outgoing: [] }, surface: { receives: [] } } }),
  ).toBe(`Pack "example" runtime ${path} does not match its accepted declarations`);
});

it.each([null, [], { features: [] }, { features: { notes: null, preferences: {} } }])(
  'refuses malformed runtime records: %j',
  (registration) => {
    expect(
      backendBindingProblem(manifest, registration, { notes: { system: { incoming: [], outgoing: [] }, surface: { receives: [] } } }),
    ).toBeDefined();
  },
);

it.each(['features', 'services', 'repositories'])('refuses explicit null %s even when nothing is declared', (key) => {
  const empty = ManifestSchema.parse({ id: 'empty', name: 'Empty', version: '1.0.0' });
  expect(backendBindingProblem(empty, { [key]: null })).toContain(`runtime ${key}`);
  expect(backendBindingProblem(empty, {})).toBeUndefined();
});

it('refuses undeclared services before registration, catalog publication or authority binding', () => {
  const registry = createNativePackTestRegistry();
  const catalog = registry.settingsCatalog();
  let bound = false;
  const empty = ManifestSchema.parse({ id: 'undeclared', name: 'Undeclared', version: '1.0.0' });
  expect(() =>
    registry.registerPack(
      {
        id: empty.id,
        services: { ghost: {} },
        bindServices: () => {
          bound = true;
          return () => {};
        },
      },
      {
        id: empty.id,
        name: empty.name,
        version: empty.version,
        dir: '/packs/undeclared',
        declarationRevision: 'accepted',
        manifest: empty,
      },
    ),
  ).toThrow('runtime services does not match');
  expect(bound).toBe(false);
  expect(registry.getPackRegistration(empty.id)).toBeNull();
  expect(registry.getRegisteredServices()).not.toHaveProperty('ghost');
  expect(registry.settingsCatalog()).toBe(catalog);
});
