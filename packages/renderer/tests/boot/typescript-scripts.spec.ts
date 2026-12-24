// @vitest-environment node
// The window's TypeScript worker as it answers an editor, over texts held here where a window's editors hold them
import { expect, it } from 'vitest';
import { AppTypeScriptWorker } from '@/boot/typescript-scripts';
import { scriptModulePath, scriptScopePath } from '@apackdev/ui/monaco/script-paths';

const URI = 'inmemory://model/1';
const DEFS = '@app/defs/action';
const DEFINITIONS = `declare module "${DEFS}" { export const services: { notes: { append(id: string, text: string): Promise<void> } } }`;
const scopeOf = (...names: string[]) =>
  [
    `/// <reference path="${scriptModulePath(DEFS)}" />`,
    `import * as _dsl from '${DEFS}';`,
    'declare global {',
    ...names.map((name) => `const ${name};`),
    '}',
  ].join('\n');

/** A worker over `texts`, and what a window does to it afterwards */
function start(texts: Record<string, string>, declared: Record<string, string> = {}) {
  let version = 0;
  const libs = (files: Record<string, string>) =>
    Object.fromEntries(Object.entries(files).map(([path, content]) => [path, { content, version: ++version }]));
  const models = new Map(Object.entries(texts).map(([uri, text]) => [uri, { text, version: 1 }]));
  const context = {
    host: {},
    getMirrorModels: () =>
      [...models].map(([uri, model]) => ({
        uri: { path: new URL(uri).pathname, toString: () => uri },
        version: model.version,
        getValue: () => model.text,
      })),
  };
  // As Monaco starts the worker for the `typescript` language
  const worker = new AppTypeScriptWorker(context as never, {
    compilerOptions: { allowNonTsExtensions: true, target: 99 },
    extraLibs: libs({ [scriptModulePath(DEFS)]: DEFINITIONS, ...declared }),
  });
  return {
    worker,
    declare: (files: Record<string, string>) => worker.updateExtraLibs(libs(files)),
    completions: async (uri: string) => {
      const text = models.get(uri)!.text;
      return (await worker.getCompletionsAtPosition(uri, text.length))?.entries.map(({ name }) => name) ?? [];
    },
    /** What the author is told is wrong, by code */
    told: async (uri: string) =>
      [...(await worker.getSyntacticDiagnostics(uri)), ...(await worker.getSemanticDiagnostics(uri))].map(({ code }) => code),
  };
}
const startScript = (text: string, ...names: string[]) => start({ [URI]: text }, { [scriptScopePath(URI)]: scopeOf(...names) });

it('reads a script as the body of an async function that has what its scope declares', async () => {
  const { told, completions } = startScript('await services.notes.', 'services: typeof _dsl.services');
  expect(await completions(URI)).toEqual(['append']);
  const { told: whole } = startScript(
    'const z = 1;\nif (params.quiet) return;\nawait services.notes.append(params.id, `${z}`);\nreturn { done: true };',
    'services: typeof _dsl.services',
    'params: { id: string; quiet: boolean }',
    // Its own `z` hides the one it is given
    'z: string',
  );
  expect(await whole(URI)).toEqual([]);
  expect(await told(URI)).not.toEqual([]);
});

it.each([
  ['a name that nothing has', 'return servces;', 2552],
  ['a name in shorthand that nothing has', 'return { nothing };', 18004],
  ['a member one letter off', "services.notes.apend('a', 'b')", 2551],
  ['a param that it does not take', 'return params.title;', 2339],
  ['one it takes out of its params', 'const { id, title } = params;', 2339],
  ['a value set twice', 'const one = 1; one = 2;', 2588],
  ['a type, which JavaScript has none of', 'const one: number = 1;', 8010],
  ['text that does not parse', 'const = 1;', 1134],
])('tells the author of %s', async (_what, text, code) => {
  expect(await startScript(text, 'services: typeof _dsl.services', 'params: { id: string }').told(URI)).toContain(code);
});

it('says where in the script it is, and what a script leaves unused', async () => {
  const text = 'const one = 1;\nconst two = 2;\nreturn { one, services, thre: services.note };';
  const { worker } = startScript(text, 'services: typeof _dsl.services');
  const [misspelt] = await worker.getSemanticDiagnostics(URI);
  expect(misspelt).toMatchObject({ code: 2551, start: text.indexOf('note'), length: 4 });
  // What it might have meant is in the declarations
  expect(misspelt.relatedInformation).toMatchObject([{ file: { fileName: scriptModulePath(DEFS) } }]);
  // `one` is used by the `return`
  expect(await worker.getSuggestionDiagnostics(URI)).toMatchObject([{ start: text.indexOf('two'), length: 3, file: { fileName: URI } }]);
});

it('says nothing of the types it works out, of a service it does not know, nor of what only Node has', async () => {
  const text = "const seen = {};\nseen.one = 1;\nservices.notes.append(1);\nservices.other;\nreturn process.env.HOME + require('fs');";
  const { told } = startScript(text, 'services: typeof _dsl.services', 'require: (name: string) => unknown');
  expect(await told(URI)).toEqual([]);
});

it('says nothing of params that are not the ones it was given', async () => {
  const text = "for (const params of ['a']) params.title;\nconst given = params.id;\nconst { title } = given;\nreturn given.title;";
  expect(await startScript(text, 'params: { id: string }').told(URI)).toEqual([]);
});

it('keeps what one script may name from every other text', async () => {
  const [other, file] = ['inmemory://model/2', 'file:///repo/index.ts'];
  const { completions, told } = start(
    { [URI]: 'params.', [other]: 'params.', [file]: 'const value: Thing = params;\nser' },
    {
      [scriptScopePath(URI)]: scopeOf('params: { mine: string }'),
      [scriptScopePath(other)]: scopeOf('params: { theirs: string }', 'services: typeof _dsl.services'),
    },
  );
  expect(await completions(URI)).toEqual(['mine']);
  expect(await completions(other)).toEqual(['theirs']);
  expect(await completions(file)).not.toContain('services');
  // The app has neither the file's settings nor what it imports, so it can't say what a name in it is
  expect(await told(file)).toEqual([]);
});

it('follows what a script may name, and forgets the script with its scope', async () => {
  const { completions, declare } = startScript('services.', 'services: typeof _dsl.services');
  expect(await completions(URI)).toEqual(['notes']);
  await declare({
    [scriptModulePath(DEFS)]: `declare module "${DEFS}" { export const services: { files: string } }`,
    [scriptScopePath(URI)]: scopeOf('services: typeof _dsl.services'),
  });
  expect(await completions(URI)).toEqual(['files']);

  await declare({});
  expect(await completions(URI)).not.toContain('files');
});

it('reads JSX in a text that comes with no file name, and still says where it does not parse', async () => {
  const [whole, broken, cast] = ['inmemory://model/1', 'inmemory://model/2', 'inmemory://model/3'];
  const jsx = 'export const Row = ({ label }: { label: string }) => <li title={label}>{label}</li>;';
  const { told, worker } = start({
    [whole]: jsx,
    [broken]: `${jsx}\nconst one = ;`,
    // Which `.tsx` has no room for
    [cast]: 'const box = <HTMLElement>document.body;',
  });
  expect(await told(whole)).toEqual([]);
  const missing = `${jsx}\nconst one = `.length;
  expect(await worker.getSyntacticDiagnostics(broken)).toMatchObject([{ code: 1109, start: missing, file: { fileName: broken } }]);
  expect(await told(cast)).toEqual([]);
});
