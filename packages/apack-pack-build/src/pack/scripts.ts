// The text of a pack's scripts. The app runs a script from it, away from its file, so an import, or a function beside it, is
// a name that nothing answers there. It type-checks all the same, and would fail for whoever runs it.
import ts from 'typescript';
import { SCRIPT_NAMES, type Pack, type ScriptDefinition } from '@apackdev/sdk/define';
import { scriptText } from '@apackdev/sdk/framework';

/** As TypeScript says of a name it doesn't find, whichever remedy it goes on to suggest */
const NOT_FOUND = /^(?:Cannot find name|No value exists in scope for the shorthand property) '([^']+)'/;
/** What becomes of an imported name: `import_define.text` in a pack's bundle, `__vite_ssr_import_0__.text` where vitest runs it */
const IMPORTED = /^(?:import_|__vite_ssr_import_)\w+\.(\w+)/;

/**
 * A script with the names in its text that its author wrote, where what loaded the pack has others. vitest's loader has one of
 * its own for `import()`. A bundler gives a function's name another where a module of the pack has that one at its top, as
 * each does that imports `services`: `run({ params, services: services2 })`.
 */
export function asWritten({ run, ...script }: ScriptDefinition): ScriptDefinition {
  const text = withOwnNames(run.toString().replaceAll('__vite_ssr_dynamic_import__(', 'import('));
  return { ...script, run: Object.assign(run.bind(undefined), { toString: () => text }) };
}

function withOwnNames(text: string): string {
  const [brackets = ''] = /^[^({]*\(\s*\{[^{}]*\}/.exec(text) ?? [];
  const own = new Map([...brackets.matchAll(/([\w$]+): (\1\d+)/g)].map(([, name, given]) => [given!, name!]));
  if (own.size === 0) return text;

  // As a method of an object, or as the value of one
  const before = /^(?:async\s+)?run\s*\(/.test(text) ? '({ ' : '({ run: ';
  const source = ts.createSourceFile('script.js', `${before}${text} })`, ts.ScriptTarget.ESNext, true);
  let written = '';
  let done = before.length;
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit);
    if (!ts.isIdentifier(node) || !own.has(node.text) || isKey(node)) return;
    const { parent } = node;
    const name = own.get(node.text)!;
    const key = ts.isBindingElement(parent) ? parent.propertyName : ts.isPropertyAssignment(parent) ? parent.name : undefined;
    // `services: services2` was `services`, and what is `log2` alone now was `log2: log`
    const from = key?.getText() === name ? key : node;
    written += source.text.slice(done, from.getStart()) + (ts.isShorthandPropertyAssignment(parent) ? `${node.text}: ${name}` : name);
    done = node.end;
  };
  visit(source);
  return written + source.text.slice(done, before.length + text.length);
}

/** Whether it is the name of something's property, as in `Math.log2`, and stands for no value of its own */
function isKey(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return 'name' in parent && parent.name === node && !ts.isShorthandPropertyAssignment(parent);
}

/** What a script uses that it won't have, each a sentence that says which */
export function scriptProblems({ definition: { scripts = [] } }: Pack): string[] {
  const sources = new Map<string, ts.SourceFile>();
  const fileOf = (id: string) => `${id}.ts`;
  for (const { id, run } of scripts) {
    const text = scriptText(run);
    if (text === undefined) continue;
    // A module, so its names are its own: the body of a function that is given what every script is
    const body = `export async function run(${SCRIPT_NAMES.join(', ')}) {\n${text}\n}`;
    sources.set(fileOf(id), ts.createSourceFile(fileOf(id), body, ts.ScriptTarget.ESNext));
  }
  const program = ts.createProgram({
    rootNames: [...sources.keys()],
    // Without TypeScript's own declarations: what else a script may name, this process has, being the Node the backend is
    options: { noLib: true, noResolve: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    host: {
      getSourceFile: (file) => sources.get(file),
      fileExists: (file) => sources.has(file),
      readFile: (file) => sources.get(file)?.text,
      writeFile: () => {},
      getDefaultLibFileName: () => '',
      getCurrentDirectory: () => '',
      getCanonicalFileName: (file) => file,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
    },
  });
  return scripts.flatMap(({ id }) => {
    const source = sources.get(fileOf(id));
    if (!source) return [];
    const outside = program.getSemanticDiagnostics(source).flatMap(({ messageText, start = 0 }) => {
      const name = NOT_FOUND.exec(ts.flattenDiagnosticMessageText(messageText, ' '))?.[1];
      return name === undefined || name in globalThis ? [] : [IMPORTED.exec(source.text.slice(start))?.[1] ?? name];
    });
    if (outside.length === 0) return [];
    const names = [...new Set(outside)].join(', ');
    return [
      `The script "${id}" uses ${names} from outside its \`run\`. It runs from its text, away from its file: write that inside, or call a service`,
    ];
  });
}
