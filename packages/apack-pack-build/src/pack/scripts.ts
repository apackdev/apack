// What a script uses that it won't have. The app runs a script from its text, away from its file, so an import, or a
// function beside it, is a name that nothing answers there. It type-checks all the same, and would fail for whoever runs it.
import ts from 'typescript';
import { SCRIPT_NAMES, type Pack } from '@apackdev/sdk/define';
import { scriptText } from '@apackdev/sdk/framework';

/** As TypeScript says of a name it doesn't find, whichever remedy it goes on to suggest */
const NOT_FOUND = /^(?:Cannot find name|No value exists in scope for the shorthand property) '([^']+)'/;
/** What becomes of an imported name: `import_define.text` in a pack's bundle, `__vite_ssr_import_0__.text` where vitest runs it */
const IMPORTED = /^(?:import_|__vite_ssr_import_)\w+\.(\w+)/;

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
