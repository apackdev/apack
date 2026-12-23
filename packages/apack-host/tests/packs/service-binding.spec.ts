import { afterEach, describe, expect, it, vi } from 'vitest';
import { _createPackServices } from '@apackdev/sdk/services';
import { startTestRuntime, testRootEvents, nativePackDeclarationFixture } from '@apackdev/sdk/testing';
import { bindHost } from '@apackdev/sdk/runtime';
import { boundHost, unbindHost } from '@apackdev/sdk/runtime/internals';
import type { NativePackDeclaration, PackRegistration } from '@apackdev/sdk/framework';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT, type PackManifest } from '@apackdev/pack-format';
import type { PackCatalogEntry } from '../../src/packs/catalog.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const mocks = new Map<string, unknown>();
const packs = createPackRegistry({ serviceOverrides: mocks });
startTestRuntime({
  packs: { ...packs, getRegisteredServices: () => ({ ...packs.getRegisteredServices(), ...Object.fromEntries(mocks) }) },
});
const host = boundHost();
const declared = new Map<string, NativePackDeclaration>();
function register(declaration: NativePackDeclaration, registration: PackRegistration) {
  declared.set(declaration.id, declaration);
  packs.catalog.setNative([...declared.values()]);
  packs.registerPack(registration);
}
function caller(id = 'consumer', services = ['provider/search']) {
  const generated = _createPackServices();
  register(
    { id, dependencies: { provider: '*' }, consumes: { services } },
    { id, dependencies: { provider: '*' }, bindServices: generated.bindServices },
  );
  return generated;
}
afterEach(() => {
  for (const id of declared.keys()) if (packs.getPackRegistration(id)) packs.unregisterPack(id);
  vi.restoreAllMocks();
  declared.clear();
  packs.catalog.setNative([]);
  mocks.clear();
  if (boundHost() !== host) {
    unbindHost();
    bindHost(host);
  }
});
class Search {
  #text = 'original';
  read() {
    return this.#text;
  }
  nested = Object.freeze({ read: () => this.#text });
}
const provider = { id: 'provider', services: { search: 'unavailable.ts#search' } };

describe('accepted service bindings', () => {
  it('filters untyped access and preserves private receivers and frozen nested services', () => {
    register(provider, { id: 'provider', services: { search: Object.freeze(new Search()) } });
    const generated = caller('consumer', ['provider/search', 'host/onboarding']);
    expect(Object.keys(generated.services).sort()).toEqual(['emitter', 'logger', 'onboarding', 'repository', 'search', 'settings']);
    expect(() => generated.services.appData).toThrow(/consumer.*appData.*consumes.services/);
    expect('inference' in generated.services).toBe(false);
    const search = generated.services.search as Search;
    const { read } = search;
    const nestedRead = search.nested.read;
    expect(read === search.read).toBe(true);
    expect(read()).toBe('original');
    expect(nestedRead()).toBe('original');
    packs.unregisterPack('consumer');
    expect(() => read()).toThrow('revoked');
    expect(() => nestedRead()).toThrow('revoked');
  });

  it('retires provider handles even when the same registration and service object are reused', () => {
    const registration = { id: 'provider', services: { search: new Search() } };
    register(provider, registration);
    const generated = caller();
    const retained = generated.services.search as Search;
    const read = retained.read;
    packs.replacePack(registration);
    expect(() => read()).toThrow('retired provider');
    expect(() => retained.nested.read()).toThrow('retired provider');
    expect((generated.services.search as Search).read()).toBe('original');
    packs.unregisterPack('provider');
    expect(() => generated.services.search).toThrow('provider "provider" is not ready');
  });

  it.each(['caller', 'provider'] as const)('retires a service that is one function with its %s', (retired) => {
    const registration = { id: 'provider', services: { search: (query: string) => `original:${query}` } };
    register(provider, registration);
    const generated = caller();
    const retained = generated.services.search as (query: string) => string;
    expect(retained('direct')).toBe('original:direct');
    if (retired === 'caller') packs.unregisterPack('consumer');
    else packs.replacePack(registration);
    expect(() => retained('late')).toThrow(retired === 'caller' ? 'revoked' : 'retired provider');
    if (retired === 'provider') expect((generated.services.search as typeof retained)('new')).toBe('original:new');
  });

  it('reads a value a service offers when it is asked for, however long ago the service was taken', () => {
    let status = 'starting';
    register(provider, {
      id: 'provider',
      services: {
        search: {
          get status() {
            return status;
          },
        },
      },
    });
    const generated = caller();
    const search = generated.services.search as { status: string };
    expect(search.status).toBe('starting');
    status = 'ready';
    expect(search.status).toBe('ready');
    packs.unregisterPack('consumer');
    expect(() => search.status).toThrow('revoked');
  });

  it('keeps another registrys same-named service and overrides out of this selection', () => {
    register(provider, { id: 'provider', services: { search: { read: () => 'original' } } });
    mocks.set('search', { read: () => 'mocked' });
    const first = caller();
    const second = _createPackServices();
    const isolated = createPackRegistry({
      nativeDeclarations: [provider, { id: 'other', dependencies: { provider: '*' }, consumes: { services: ['provider/search'] } }],
    });
    isolated.registerPack({ id: 'provider', services: { search: { read: () => 'isolated' } } });
    isolated.registerPack({ id: 'other', dependencies: { provider: '*' }, bindServices: second.bindServices });
    try {
      expect((first.services.search as Search).read()).toBe('mocked');
      expect((second.services.search as Search).read()).toBe('isolated');
    } finally {
      isolated.unregisterPack('other');
      isolated.unregisterPack('provider');
    }
  });

  it('keeps disabled actors bound until retirement while refusing other callers access to the provider', () => {
    const manifest: PackManifest = {
      id: 'provider',
      name: 'Provider',
      version: '1.0.0',
      extensions: { services: { search: 'unavailable.ts#search' } },
    };
    const declarationRevision = _declarationRevision(manifest);
    const entry: PackCatalogEntry = {
      dir: '/unavailable/provider',
      enabled: true,
      snapshot: {
        format: PACK_SNAPSHOT_FORMAT,
        declarationRevision,
        manifest,
        types: { entities: {}, relKinds: {}, roles: {} },
        entityDestinations: {},
        facades: {},
      },
    };
    packs.catalog.replace([entry]);
    const own = _createPackServices();
    packs.registerPack(
      { id: 'provider', declarationRevision, services: { search: new Search() }, bindServices: own.bindServices },
      { id: 'provider', name: manifest.name, version: manifest.version, dir: entry.dir, manifest, declarationRevision },
    );
    try {
      const peer = caller();
      const ownServices = own.services;
      const ownRead = (ownServices.search as Search).read;
      const peerRead = (peer.services.search as Search).read;
      packs.catalog.replace([{ ...entry, enabled: false }]);
      expect(ownRead()).toBe('original');
      expect((own.services.search as Search).read()).toBe('original');
      expect(() => peerRead()).toThrow('retired provider');
      expect(() => peer.services.search).toThrow('not ready');
      packs.unregisterPack('provider');
      expect(() => ownRead()).toThrow('revoked');
      expect(() => ownServices.search).toThrow('revoked');
    } finally {
      if (packs.getPackRegistration('provider')) packs.unregisterPack('provider');
      packs.catalog.replace([]);
    }
  });

  it('keeps a draining callers own service on its original generation until coordinated retirement', () => {
    const first = _createPackServices();
    const next = _createPackServices();
    register(
      { id: 'consumer', services: { own: 'unavailable.ts#own' } },
      { id: 'consumer', services: { own: { read: () => 'old' } }, bindServices: first.bindServices },
    );
    let retire!: () => string[];
    packs.replacePack({ id: 'consumer', services: { own: { read: () => 'new' } }, bindServices: next.bindServices }, undefined, {
      retireBinding: (dispose) => {
        retire = dispose;
      },
    });
    const old = first.services.own as { read(): string };
    expect(old.read()).toBe('old');
    expect((next.services.own as { read(): string }).read()).toBe('new');
    retire();
    expect(() => old.read()).toThrow('revoked');
  });

  it('keeps host replacement separate from reused host implementations', () => {
    const generated = caller('consumer', ['host/onboarding']);
    const onboarding = generated.services.onboarding as { isComplete(): boolean };
    const read = onboarding.isComplete;
    unbindHost();
    bindHost({ ...host });
    expect(() => read()).toThrow('retired runtime or host');
    expect(() => generated.services.onboarding).toThrow('retired runtime or host');
    unbindHost();
    bindHost(host);
    expect(() => read()).toThrow('retired runtime or host');
  });

  it('uses test mocks only within the declared selection and allows started calls to settle', async () => {
    let finish!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      finish = resolve;
    });
    register(provider, { id: 'provider', services: { search: new Search() } });
    mocks.set('search', { read: () => pending });
    mocks.set('appData', {
      reset: () => {
        throw new Error('Must remain hidden');
      },
    });
    const generated = caller();
    const result = (generated.services.search as { read(): Promise<string> }).read();
    packs.unregisterPack('provider');
    finish('completed original call');
    await expect(result).resolves.toBe('completed original call');
    expect(() => generated.services.appData).toThrow(/consumer.*appData.*consumes.services/);
  });

  it('allows an accepted stream and result to finish after retirement without starting new calls', async () => {
    const result = { text: 'original result' };
    const stream = {
      textStream: (async function* () {
        yield 'original stream';
      })(),
    };
    mocks.set('inference', { generateText: async () => result, streamText: async () => stream });
    const generated = caller('consumer', ['host/inference']);
    const inference = generated.services.inference as { generateText(): Promise<typeof result>; streamText(): Promise<typeof stream> };
    const pending = inference.generateText();
    const running = await inference.streamText();
    packs.unregisterPack('consumer');
    expect((await pending) === result).toBe(true);
    const text = [];
    for await (const part of running.textStream) text.push(part);
    expect(text).toEqual(['original stream']);
    expect(() => inference.generateText()).toThrow('revoked');
  });

  it('keeps named action logging and sends inside the accepted selection and lifetime', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    register(
      { id: 'receiver', features: { destination: { description: 'Attribute sends to the declared role.', designation: 'brain' } } },
      { id: 'receiver', features: { destination: { designation: 'brain' } } },
    );
    const generated = caller('consumer', ['host/onboarding']);
    const factory = generated.servicesForAction;
    const action = factory('Example');
    expect(Object.keys(action)).toEqual(Object.keys(generated.services));
    expect(() => action.appData).toThrow(/consumer.*appData.*consumes.services/);
    const log = (action.logger as { info(message: string): void }).info;
    const send = (action.emitter as { tell(to: { role: string }, event: { type: string }): void }).tell;
    const messages: unknown[] = [];
    const logs: unknown[] = [];
    const stops = [testRootEvents.onIncoming((message) => messages.push(message)), testRootEvents.onLog((event) => logs.push(event))];
    try {
      log('Hello');
      send({ role: 'brain' }, { type: 'RUN' });
      expect(logs).toContainEqual(expect.objectContaining({ source: 'action:Example', message: 'Hello' }));
      expect(messages).toContainEqual(expect.objectContaining({ from: 'consumer', via: 'action:Example', event: { type: 'RUN' } }));
      packs.unregisterPack('consumer');
      expect(() => log('Late')).toThrow('revoked');
      expect(() => send({ role: 'brain' }, { type: 'LATE' })).toThrow('revoked');
      const replacement = caller('consumer', ['host/onboarding']);
      expect(() => factory('Late')).toThrow('revoked');
      expect(() => replacement.servicesForAction('Fresh').appData).toThrow('consumes.services');
      expect(messages).toHaveLength(1);
    } finally {
      stops.forEach((stop) => stop());
    }
  });
});

it('keeps a pack from changing a service that others share', () => {
  const original = { read: () => 'original', nested: { value: 'original' } };
  register(provider, { id: 'provider', services: { search: original } });
  const generated = caller();
  const facade = generated.services.search as typeof original;
  expect(Reflect.set(facade, 'read', () => 'patched')).toBe(false);
  expect(Reflect.defineProperty(facade, 'read', { value: () => 'patched' })).toBe(false);
  expect(Reflect.deleteProperty(facade, 'read')).toBe(false);
  expect(Reflect.setPrototypeOf(facade, {})).toBe(false);
  expect(Reflect.set(facade.nested, 'value', 'patched')).toBe(false);
  expect(facade.read()).toBe('original');
  packs.unregisterPack('consumer');
  expect(original.read()).toBe('original');
  expect(original.nested.value).toBe('original');
});

it('gives a contributed step its own service selection, sender identity and retirement lifetime', () => {
  const generated = _createPackServices();
  const step = { type: 'foreign-step', node: { label: 'Foreign step' }, runtime: { handler: vi.fn() } };
  register(
    { ...nativePackDeclarationFixture({ id: 'step-owner', steps: [step] }), consumes: { services: ['host/onboarding'] } },
    { id: 'step-owner', steps: [step], bindServices: generated.bindServices },
  );
  register(
    { id: 'receiver', features: { destination: { description: 'Receive the foreign step event.', designation: 'brain' } } },
    { id: 'receiver', features: { destination: { designation: 'brain' } } },
  );
  const accepted = packs.stepBindings().get(step.type)!;
  const factory = accepted.servicesForAction;
  const services = factory('Foreign step');
  expect(() => services.inference).toThrow(/step-owner.*inference.*consumes.services/);
  expect(services.onboarding).toBeDefined();
  const logs: unknown[] = [];
  const messages: unknown[] = [];
  const stopMessages = testRootEvents.onIncoming((message) => messages.push(message));
  const stop = testRootEvents.onLog((event) => logs.push(event));
  vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    (services.logger as { info(message: string): void }).info('Step ran');
    expect(logs).toContainEqual(expect.objectContaining({ source: 'action:Foreign step', message: 'Step ran' }));
    (services.emitter as { tell(to: { role: string }, event: { type: string }): void }).tell({ role: 'brain' }, { type: 'STEP' });
    expect(messages).toContainEqual(expect.objectContaining({ from: 'step-owner', via: 'action:Foreign step', event: { type: 'STEP' } }));
    packs.unregisterPack('step-owner');
    expect(() => factory('Late')).toThrow('revoked');
  } finally {
    stop();
    stopMessages();
  }
});

it('gives a step of a pack that binds nothing what any script is handed, under the name of its action', () => {
  register(provider, { id: 'provider', services: { search: { read: () => 'found' } } });
  const step = { type: 'own-step', node: { label: 'Own step' }, runtime: { handler: vi.fn() } };
  register(nativePackDeclarationFixture({ id: 'step-owner', steps: [step] }), { id: 'step-owner', steps: [step] });
  const services = packs.stepBindings().get(step.type)!.servicesForAction('Greet');
  expect((services.search as Search).read()).toBe('found');
  expect(services.inference).toBe(host.services.inference);
  const logs: unknown[] = [];
  const stop = testRootEvents.onLog((event) => logs.push(event));
  vi.spyOn(console, 'info').mockImplementation(() => {});
  (services.logger as { info(message: string): void }).info('Step ran');
  stop();
  expect(logs).toContainEqual(expect.objectContaining({ source: 'action:Greet', message: 'Step ran' }));
});
