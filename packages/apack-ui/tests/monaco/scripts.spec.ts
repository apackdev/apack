import { afterEach, beforeEach, expect, it } from 'vitest';
import { effectScope, ref, type ComputedRef, type EffectScope } from 'vue';
import type { CatalogPack } from '@apackdev/sdk/framework';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing/fe';
import { scriptModulePath, scriptScopePath } from '../../src/monaco/script-paths.ts';
import { setScriptLibs, useDslLibs, type ScriptLibs, type ScriptParams } from '../../src/monaco/scripts.ts';
import { fakeMonaco } from '../_support/monaco.ts';

/** A pack whose scripts of the language `memo` may use these names */
const packWith = (globals: Record<string, string>): CatalogPack => ({
  enabled: true,
  manifest: { id: 'author', name: 'Author', version: '1.0.0', features: {}, dsl: { memo: { globals } } },
});
const TYPES = 'declare module "@app/defs/memo" { export interface Item { before: string } }';

let packs: CatalogPack[];
let types: Record<string, string>;
let publish: () => void;
let scope: EffectScope;
beforeEach(() => {
  packs = [packWith({ item: '_dsl.Item' })];
  types = { memo: TYPES };
  scope = effectScope();
  startFeTestRuntime({
    catalog: {
      status: () => 'ready',
      packs: () => packs,
      dslDefinitions: () => ({ author: types }),
      subscribe(listener) {
        publish = listener;
        return () => {};
      },
    },
  });
});
afterEach(() => {
  scope.stop();
  stopFeTestRuntime();
});

it('declares the names of a DSL type and the parameters a script is given, and follows both', () => {
  const params = ref<ScriptParams>({ 'title': { type: 'string' }, 'a list': { type: 'array' }, 'run': { type: '_dsl.Item' } });
  const libs = scope.run<ComputedRef<ScriptLibs>>(() => useDslLibs('memo', params))!;
  expect(libs.value.scope).toContain('const item: _dsl.Item;');
  expect(libs.value.scope).toContain('const params: { "title": string; "a list": any[]; "run": _dsl.Item };');
  expect(libs.value.modules).toEqual({ '@app/defs/memo': TYPES });

  params.value = { count: { type: 'number' } };
  packs = [packWith({ later: '_dsl.Item' })];
  publish();
  expect(libs.value.scope).toContain('const later: _dsl.Item;');
  expect(libs.value.scope).toContain('const params: { "count": number };');
  expect(libs.value.scope).not.toContain('const item');
  expect(libs.value.scope).not.toContain('title');
});

it('has the types of the names as soon as the window was sent them', () => {
  types = {};
  const libs = scope.run(() => useDslLibs('memo'))!;
  expect(libs.value).toEqual({ scope: expect.stringContaining('const item: _dsl.Item;'), modules: {} });
  types = { memo: TYPES };
  publish();
  expect(libs.value.modules).toEqual({ '@app/defs/memo': TYPES });
});

it('declares no name that nothing declares', () => {
  packs = [];
  expect(scope.run(() => useDslLibs('memo'))!.value).toEqual({ scope: expect.not.stringContaining('const '), modules: {} });
});

it('gives each script a scope of its own that goes with it, and all of them the same modules', () => {
  const { monaco, libs } = fakeMonaco();
  const [one, two] = [monaco.editor.createModel('', 'typescript'), monaco.editor.createModel('', 'typescript')];
  const scopeOf = (model: typeof one) => libs.get(scriptScopePath(model.uri.toString()));
  const module = scriptModulePath('@app/defs/memo');

  setScriptLibs(monaco, one, { scope: 'declare const a: string;', modules: { '@app/defs/memo': 'first' } });
  setScriptLibs(monaco, two, { scope: 'declare const b: string;', modules: { '@app/defs/memo': 'second' } });
  expect(libs.get(module)).toBe('second');
  expect(scopeOf(one)).toBe(`/// <reference path="${module}" />\ndeclare const a: string;`);

  setScriptLibs(monaco, one, { scope: 'declare const c: string;' });
  expect(scopeOf(one)).toBe('declare const c: string;');

  one.dispose();
  expect(scopeOf(one)).toBeUndefined();
  expect(scopeOf(two)).toContain('const b');
  expect(libs.get(module)).toBe('second');
});
