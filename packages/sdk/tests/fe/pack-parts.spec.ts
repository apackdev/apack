// What packs add to a window, in its two halves: what a pack says, which is there while it is installed, and its code, which
// is there while the frontend of the build that is installed is loaded
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, shallowRef, watchEffect } from 'vue';
import { defineFeature, definePack } from '../../src/define/index.ts';
import {
  getArtifactBinding,
  getBlockBinding,
  getReferenceCategoryBinding,
  getReferenceCategoryDeclarations,
  getReferenceTypeBinding,
  getReferenceTypeDeclaration,
  onReferenceBindingsChanged,
  onReferenceDeclarationsChanged,
  useArtifactDeclarations,
  useBlockDeclarations,
  useDslDeclarations,
  type FrontendBinding,
} from '../../src/fe/pack-parts.ts';
import { describePack, type CatalogPack, type DslDefinitions, type PackCatalogView } from '../../src/framework/index.ts';
import { startFeTestRuntime, stopFeTestRuntime } from '../../src/testing/fe-runtime.ts';

const useItems = vi.fn(() => shallowRef([]));
const manifest = describePack(
  definePack({
    id: 'author',
    name: 'Author',
    features: {
      notes: defineFeature({
        description: 'Notes',
        artifacts: { page: { icon: 'File' } },
        blocks: { ask: { kind: 'input' } },
        references: {
          types: { note: { category: 'notes', icon: 'File', svgElements: [] } },
          categories: { notes: { label: 'Notes', icon: 'File', useItems: './use-items.ts' } },
        },
      }),
    },
    dsl: { memo: { entry: './memo.d.ts' } },
  }),
  { version: '1.0.0' },
);

/** The code of each kind, as the window holds it: what is in it is not looked at here */
const code = <T>(binding: unknown): FrontendBinding<T> => ({ packId: 'author', build: 'one', binding: binding as T });
const tables = () => ({
  artifacts: new Map([['page', code<never>({ type: 'page' })]]),
  blocks: new Map([['ask', code<never>({ type: 'ask' })]]),
  types: new Map([['note', code<never>({ category: 'notes' })]]),
  categories: new Map([['notes', code<never>({ useItems })]]),
});

const installed: CatalogPack = { manifest, enabled: true, build: 'one' };
let packs: CatalogPack[];
let status: ReturnType<PackCatalogView['status']>;
let definitions: DslDefinitions | undefined;
let bindings: ReturnType<typeof tables>;
type Listener = (packId: string) => void;
const said = new Set<Listener>();
const loaded = new Set<Listener>();
const listen =
  (listeners: Set<Listener>) =>
  (listener: Listener): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
const call = (listeners: Set<Listener>) => {
  for (const listener of listeners) listener('author');
};

beforeEach(() => {
  packs = [installed];
  status = 'ready';
  definitions = undefined;
  bindings = tables();
  startFeTestRuntime({
    // Sent as they are first asked for, as a window's are
    catalog: { status: () => status, packs: () => packs, dslDefinitions: () => (definitions ??= {}), subscribe: listen(said) },
    packs: {
      designation: () => undefined,
      surfaces: () => [],
      textEditor: () => [],
      appExtension: () => undefined,
      onChanged: listen(loaded),
      stepIcon: () => undefined,
      artifactBindings: () => bindings.artifacts,
      blockBindings: () => bindings.blocks,
      referenceTypes: () => bindings.types,
      referenceCategories: () => bindings.categories,
    },
  });
});
afterEach(stopFeTestRuntime);

/** What a composable answers now, in a scope that ends with the call */
function once<T>(use: () => { value: T }): T {
  const scope = effectScope();
  const value = scope.run(use)!.value;
  scope.stop();
  return value;
}

describe('what packs say of their parts', () => {
  it('is there for each kind, with whose it is', () => {
    expect(once(useArtifactDeclarations)).toMatchObject([{ type: 'page', packId: 'author', declaration: { icon: 'File' } }]);
    expect(once(useBlockDeclarations)).toEqual([{ type: 'ask', packId: 'author', declaration: { kind: 'input' } }]);
    expect(getReferenceTypeDeclaration('note')).toEqual({ category: 'notes', icon: 'File', svgElements: [] });
    expect(getReferenceCategoryDeclarations()).toMatchObject([{ type: 'notes', packId: 'author', declaration: { label: 'Notes' } }]);
  });

  it('stays while the pack is off, its code is not loaded or the backend is not connected, and calls none of the code', () => {
    packs = [{ ...installed, enabled: false }];
    bindings.artifacts.clear();
    status = 'disconnected';
    expect(once(useArtifactDeclarations)).toHaveLength(1);
    expect(getReferenceTypeDeclaration('note')?.category).toBe('notes');
    expect(getReferenceCategoryDeclarations()).toHaveLength(1);
    expect(useItems).not.toHaveBeenCalled();
  });

  it('is there for a language of scripts of a pack that is switched off, and asks for its types only when an editor does', () => {
    packs = [{ ...installed, enabled: false }];
    once(useBlockDeclarations);
    expect(definitions).toBeUndefined();

    const scope = effectScope();
    const languages = scope.run(useDslDeclarations)!;
    expect(languages.value).toEqual([{ type: 'memo', packId: 'author', declaration: {} }]);
    definitions = { author: { memo: 'declare const memo: string;' } };
    call(said);
    expect(languages.value[0]!.declaration.definitions).toBe('declare const memo: string;');
    scope.stop();
  });
});

describe('the code of a part', () => {
  it('is answered for each kind while the build that is installed is the one that is loaded', () => {
    expect(getArtifactBinding('page')).toBe(bindings.artifacts.get('page'));
    expect(getBlockBinding('ask')).toBe(bindings.blocks.get('ask'));
    expect(getReferenceTypeBinding('note')).toBe(bindings.types.get('note'));
    expect(getReferenceCategoryBinding('notes')).toBe(bindings.categories.get('notes'));
    expect(getBlockBinding('toString')).toBeUndefined();
  });

  it.each<[string, () => void]>([
    ['the backend has not said which packs there are', () => (status = 'loading')],
    ['the backend is not connected', () => (status = 'disconnected')],
    ['the pack is switched off', () => (packs = [{ ...installed, enabled: false }])],
    ['another build of it was installed', () => (packs = [{ ...installed, build: 'two' }])],
    ['the pack was removed', () => (packs = [])],
    ['the code is of another pack than the name', () => bindings.blocks.set('ask', { ...code<never>({}), packId: 'other' })],
    ['its frontend was taken away', () => bindings.blocks.clear()],
  ])('is none once %s', (_, happens) => {
    happens();
    expect(getBlockBinding('ask')).toBeUndefined();
  });

  it("is the app's own without a build, which neither its code nor what it says of itself has", () => {
    packs = [{ manifest, enabled: true }];
    expect(getBlockBinding('ask')).toBeUndefined();
    bindings.blocks.set('ask', { ...code<never>({}), build: undefined });
    expect(getBlockBinding('ask')).toBe(bindings.blocks.get('ask'));
  });
});

describe('following them', () => {
  it('reads again when a pack says something else and when code comes or goes, until its scope ends', async () => {
    const scope = effectScope();
    const seen: string[] = [];
    scope.run(() => {
      const blocks = useBlockDeclarations();
      watchEffect(() => {
        seen.push(`${blocks.value.length} said, ${getBlockBinding('ask') ? 'loaded' : 'not loaded'}`);
      });
    });
    bindings.blocks.clear();
    call(loaded);
    await nextTick();
    packs = [];
    call(said);
    await nextTick();
    expect(seen).toEqual(['1 said, loaded', '1 said, not loaded', '0 said, not loaded']);

    scope.stop();
    expect([said.size, loaded.size]).toEqual([0, 0]);
  });

  it('is refused where nothing would end it', () => {
    expect(() => useDslDeclarations()).toThrow('useDslDeclarations runs in a component or an effect scope');
  });

  it('tells of references by the half that changed', () => {
    const [saidMore, loadedMore] = [vi.fn(), vi.fn()];
    const stop = [onReferenceDeclarationsChanged(saidMore), onReferenceBindingsChanged(loadedMore)];
    call(said);
    expect([saidMore.mock.calls.length, loadedMore.mock.calls.length]).toEqual([1, 0]);
    call(loaded);
    expect([saidMore.mock.calls.length, loadedMore.mock.calls.length]).toEqual([1, 1]);
    for (const end of stop) end();
    expect([said.size, loaded.size]).toEqual([0, 0]);
  });
});
