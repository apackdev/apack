import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from 'vue';
import type { editor, IDisposable } from 'monaco-editor';
import { useDslDeclarations } from '@apackdev/sdk/fe';
import type { Monaco } from './load.ts';
import { scriptModulePath, scriptScopePath } from './script-paths.ts';

/**
 * What a script may name. A script is the body of a function, in JavaScript, so its names come from the function's
 * parameters and from what encloses it, and nothing in its text says what they are.
 */
export interface ScriptLibs {
  /** The text of a declaration file that declares the script's names, as globals */
  scope: string;
  /** The text of the declaration files `scope` imports from, by specifier: each declares the module it is named for */
  modules?: Record<string, string>;
}

/** A script's parameters by name, each with a type the app has for one or any that TypeScript can read in the scope */
export type ScriptParams = Record<string, { type: string }>;

const PARAM_TYPES = new Map([
  ['object', 'Record<string, any>'],
  ['array', 'any[]'],
]);

function paramsType(params: ScriptParams): string {
  const fields = Object.entries(params).map(([name, { type }]) => `${JSON.stringify(name)}: ${PARAM_TYPES.get(type) ?? type}; `);
  return `{ ${fields.join('')}[name: string]: any }`;
}

/**
 * What a script of a DSL `type` may name: the globals that the pack the type is from declares for it (`extensions.dsl`),
 * and `params` if it takes any. It follows both.
 */
export function useDslLibs(type: MaybeRefOrGetter<string>, params?: MaybeRefOrGetter<ScriptParams | undefined>): ComputedRef<ScriptLibs> {
  const declarations = useDslDeclarations();
  return computed(() => {
    const module = `@app/defs/${toValue(type)}`;
    const declared = declarations.value.find((entry) => entry.type === toValue(type));
    const given = toValue(params);
    const names = { ...declared?.declaration.globals, ...(given && { params: paramsType(given) }) };
    return {
      scope: [
        `import * as _dsl from '${module}';`,
        'declare global {',
        ...Object.entries(names).map(([name, nameType]) => `  const ${name}: ${nameType};`),
        '}',
      ].join('\n'),
      modules: declared?.definitions === undefined ? {} : { [module]: declared.definitions },
    };
  });
}

const scopes = new WeakMap<editor.ITextModel, { text: string; lib: IDisposable }>();

/**
 * Gives the script in `model` what it may name, until it is given something else or the model goes. The model's language
 * is `typescript`, for a script too: it has the one worker that scripts and the app's own files share, and the only one
 * that finds where a name of the scope is declared.
 */
export function setScriptLibs(monaco: Monaco, model: editor.ITextModel, { scope, modules = {} }: ScriptLibs): void {
  const { typescriptDefaults } = monaco.typescript;
  let text = scope;
  for (const [specifier, declarations] of Object.entries(modules)) {
    const path = scriptModulePath(specifier);
    // It stays for the next script that imports it. Newer text under the same path takes its place.
    typescriptDefaults.addExtraLib(declarations, path);
    text = `/// <reference path="${path}" />\n${text}`;
  }
  const held = scopes.get(model);
  if (held?.text === text) return;
  scopes.set(model, { text, lib: typescriptDefaults.addExtraLib(text, scriptScopePath(model.uri.toString())) });
  if (!held) model.onWillDispose(() => scopes.get(model)?.lib.dispose());
}
