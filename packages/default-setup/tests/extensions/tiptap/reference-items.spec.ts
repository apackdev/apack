import { afterEach, expect, it, vi } from 'vitest';
import { effectScope, onScopeDispose, ref } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { FrontendBinding } from '@apackdev/sdk/fe';
import type { ReferenceBindings, ReferenceTypeConfig } from '@apackdev/sdk/fe/references';
import type { CatalogPack } from '@apackdev/sdk/framework';
import { useReferenceItems } from '../../../src/extensions/tiptap/useReferenceItems.ts';

const scopes: ReturnType<typeof effectScope>[] = [];
afterEach(() => {
  for (const scope of scopes.splice(0)) scope.stop();
  stopFeTestRuntime();
});
/** A pack whose memos can be referred to, listed under `category` */
const packWith = (category = 'memos'): CatalogPack => ({
  enabled: true,
  manifest: {
    id: 'external',
    name: 'External',
    version: '1.0.0',
    features: {
      notes: {
        description: 'Memos',
        references: {
          types: { memo: { category, icon: 'NotebookText', svgElements: [] } },
          categories: { memos: { label: 'Memos', icon: 'NotebookText' } },
        },
      },
    },
  },
});
const typeBinding: FrontendBinding<ReferenceTypeConfig> = {
  packId: 'external',
  binding: { category: 'memos', icon: {}, svgElements: [] },
};
function fixture() {
  const raw = ref([{ id: 'Memo-one', label: 'First Memo', shortCode: 'M-1', type: 'memo' }]);
  const disposed = vi.fn();
  const useItems = vi.fn(() => {
    onScopeDispose(disposed);
    return raw;
  });
  const categoryBinding: FrontendBinding<ReferenceBindings['categories'][string]> = {
    packId: 'external',
    binding: { label: 'Memos', icon: {}, useItems },
  };
  const categories = new Map([['memos', categoryBinding]]);
  const types = new Map([['memo', typeBinding]]);
  const declarations = new Set<() => void>();
  const accepted = new Set<() => void>();
  const state = { packs: [packWith()], ready: true };
  startFeTestRuntime({
    catalog: {
      status: () => (state.ready ? 'ready' : 'disconnected'),
      packs: () => state.packs,
      dslDefinitions: () => ({}),
      subscribe(listener) {
        declarations.add(listener);
        return () => {
          declarations.delete(listener);
        };
      },
    },
    packs: {
      referenceTypes: () => types,
      referenceCategories: () => categories,
      onChanged(listener: () => void) {
        accepted.add(listener);
        return () => {
          accepted.delete(listener);
        };
      },
    } as never,
  });
  const category = ref<string | null>(null);
  const query = ref('');
  const active = ref(false);
  const scope = effectScope();
  scopes.push(scope);
  const reader = scope.run(() => useReferenceItems(category, query, active))!;
  const publish = () => {
    const notified = [...declarations, ...accepted];
    for (const listener of notified) listener();
  };
  const open = () => {
    category.value = 'memos';
    active.value = true;
  };
  return {
    reader,
    category,
    query,
    active,
    scope,
    categories,
    types,
    categoryBinding,
    declarations,
    accepted,
    useItems,
    disposed,
    raw,
    state,
    publish,
    open,
  };
}

it('discovers external categories without starting providers and owns only the active selection', () => {
  const f = fixture();
  expect(f.reader.categories.value).toMatchObject([{ type: 'memos', packId: 'external', declaration: { label: 'Memos' } }]);
  expect(f.useItems).not.toHaveBeenCalled();
  f.open();
  expect(f.useItems).toHaveBeenCalledOnce();
  expect(f.reader.items.value[0].id).toBe('Memo-one');
  f.query.value = 'm-1';
  expect(f.reader.items.value).toHaveLength(1);
  f.query.value = 'missing';
  expect(f.reader.items.value).toEqual([]);
  f.active.value = false;
  expect(f.disposed).toHaveBeenCalledOnce();
  expect(f.reader.items.value).toEqual([]);
  f.active.value = true;
  expect(f.useItems).toHaveBeenCalledTimes(2);
  f.category.value = null;
  expect(f.disposed).toHaveBeenCalledTimes(2);
});

it('keeps unchanged providers on unrelated publications and disposes before replacement', () => {
  const f = fixture();
  f.open();
  f.publish();
  expect(f.useItems).toHaveBeenCalledOnce();
  expect(f.disposed).not.toHaveBeenCalled();
  const replacedDisposed = vi.fn();
  const replacement = vi.fn(() => {
    expect(f.disposed).toHaveBeenCalledOnce();
    onScopeDispose(replacedDisposed);
    return ref([]);
  });
  f.categories.set('memos', { ...f.categoryBinding, binding: { ...f.categoryBinding.binding, useItems: replacement } });
  f.publish();
  expect(replacement).toHaveBeenCalledOnce();
  f.categories.clear();
  f.publish();
  expect(replacedDisposed).toHaveBeenCalledOnce();
  expect(f.reader.items.value).toEqual([]);
});

it.each(['disconnect', 'disable', 'remove'] as const)('stops provider execution on %s while following metadata', (change) => {
  const f = fixture();
  f.open();
  if (change === 'disconnect') f.state.ready = false;
  if (change === 'disable') f.state.packs = [{ ...packWith(), enabled: false }];
  if (change === 'remove') f.state.packs = [];
  f.publish();
  expect(f.disposed).toHaveBeenCalledOnce();
  expect(f.reader.items.value).toEqual([]);
  expect(f.reader.categories.value).toHaveLength(change === 'remove' ? 0 : 1);
});

it('drops unknown, inactive and wrong-category items and caps the filtered results', () => {
  const f = fixture();
  f.open();
  f.raw.value.push({ id: 'Unknown', label: 'Unknown', shortCode: 'U', type: 'unknown' });
  expect(f.reader.items.value).toHaveLength(1);
  f.types.clear();
  f.publish();
  expect(f.reader.items.value).toEqual([]);
  expect(f.useItems).toHaveBeenCalledOnce();
  f.types.set('memo', typeBinding);
  f.raw.value = Array.from({ length: 40 }, (_, index) => ({
    id: `Memo-${index}`,
    label: `Memo ${index}`,
    shortCode: `M-${index}`,
    type: 'memo',
  }));
  f.publish();
  expect(f.reader.items.value).toHaveLength(25);
  f.state.packs = [packWith('other')];
  f.publish();
  expect(f.reader.items.value).toEqual([]);
});

it('releases provider and both publication listeners on view teardown', () => {
  const f = fixture();
  f.open();
  f.scope.stop();
  expect(f.disposed).toHaveBeenCalledOnce();
  expect(f.declarations.size).toBe(0);
  expect(f.accepted.size).toBe(0);
  f.publish();
  expect(f.useItems).toHaveBeenCalledOnce();
});

it('does not publish items from setup that closes its picker synchronously', () => {
  const f = fixture();
  const stopped = vi.fn();
  f.categories.set('memos', {
    ...f.categoryBinding,
    binding: {
      ...f.categoryBinding.binding,
      useItems() {
        onScopeDispose(stopped);
        f.active.value = false;
        return f.raw;
      },
    },
  });
  f.open();
  expect(stopped).toHaveBeenCalledOnce();
  expect(f.reader.items.value).toEqual([]);
});
