// The text of a pack's scripts. The app runs a script from it, away from its file, so an import, or a function beside it, is
// a name that nothing answers there. It type-checks all the same, and would fail for whoever runs it.
import * as fs from 'node:fs';
import { Script } from 'node:vm';
import ts from 'typescript';
import { SCRIPT_NAMES, type Pack, type ScriptDefinition } from '@apackdev/sdk/define';
import { scriptText } from '@apackdev/sdk/framework';

/** As TypeScript says of a name it doesn't find, whichever remedy it goes on to suggest */
const NOT_FOUND = /^(?:Cannot find name|No value exists in scope for the shorthand property) '([^']+)'/;
/** What becomes of an imported name: `import_define.text` in a pack's bundle, `__vite_ssr_import_0__.text` where vitest runs it */
const IMPORTED = /^(?:import_|__vite_ssr_import_)\w+\.(\w+)/;

/** Where a function is in the pack's own source, its line and column from 1 */
export interface SourcePlace {
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

const withText = ({ run, ...script }: ScriptDefinition, text: string): ScriptDefinition => ({
  ...script,
  run: Object.assign(run.bind(undefined), { toString: () => text }),
});

/** A script of a pack that vitest loaded, whose loader has a name of its own for `import()` */
export const asLoaded = (script: ScriptDefinition): ScriptDefinition =>
  withText(script, script.run.toString().replaceAll('__vite_ssr_dynamic_import__(', 'import('));

/**
 * A script as its author wrote it, which is what a person reads who opens it in the app. The bundle a pack is loaded from has
 * none of its comments and empty lines, and has other names where a module of the pack has the same at its top:
 * `run({ params, services: services2 })`.
 */
export function asWritten(script: ScriptDefinition, { file, line, column }: SourcePlace): ScriptDefinition {
  // JavaScript reads a line's end as `\n` however the file has it
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n'), ts.ScriptTarget.ESNext, true);
  const start = source.getPositionOfLineAndCharacter(line - 1, column - 1);
  const find = (node: ts.Node): ts.Node | undefined =>
    ts.isFunctionLike(node) && node.getStart(source) === start ? node : ts.forEachChild(node, find);
  const run = find(source);
  const text = run && withoutTypes(run, source);
  // More of TypeScript than its types, such as a class with a field that is `readonly`, only the bundle has as JavaScript
  return text && isJavaScript(text) ? withText(script, text) : script;
}

const BEFORE_A_TYPE = [ts.SyntaxKind.ColonToken, ts.SyntaxKind.AsKeyword, ts.SyntaxKind.SatisfiesKeyword];
/** `name?: T` and `name!: T` */
const BEFORE_ITS_COLON = [ts.SyntaxKind.QuestionToken, ts.SyntaxKind.ExclamationToken];

/** The text of a function without its types, all else of it where it was */
function withoutTypes(run: ts.Node, source: ts.SourceFile): string {
  let written = '';
  let done = run.getStart(source);
  const leaveOut = (from: number, to: number) => {
    written += source.text.slice(done, from);
    done = to;
  };
  const visit = (node: ts.Node): void => {
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return leaveOut(node.getFullStart(), node.end);
    const parts = node.getChildren(source);
    for (const [index, part] of parts.entries()) {
      const [earlier, before, after] = [parts[index - 2], parts[index - 1], parts[index + 1]];
      if (ts.isTypeNode(part) && before && BEFORE_A_TYPE.includes(before.kind)) {
        const first = earlier && BEFORE_ITS_COLON.includes(earlier.kind) ? earlier : before;
        leaveOut(first.getFullStart(), part.end);
      } else if (before?.kind === ts.SyntaxKind.LessThanToken && after?.kind === ts.SyntaxKind.GreaterThanToken) {
        leaveOut(before.getStart(source), after.end);
      } else if (part.kind === ts.SyntaxKind.ExclamationToken && ts.isNonNullExpression(node)) {
        leaveOut(part.getFullStart(), part.end);
      } else visit(part);
    }
  };
  visit(run);
  return written + source.text.slice(done, run.end);
}

/**
 * A script's code with its lines as far to the left as they go together. One that begins within a string stays where it is, since
 * what is before it there is part of the string.
 */
export function atTheEdge(code: string): string {
  const before = 'async () => {\n';
  const source = ts.createSourceFile('script.js', `${before}${code}\n}`, ts.ScriptTarget.ESNext, true);
  const strings: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node)) strings.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);

  let next = before.length;
  const lines = code.split('\n').map((text, index) => {
    const start = next;
    next += text.length + 1;
    // The first begins behind the brace, so it is at the edge already
    const stays = index === 0 || strings.some((string) => string.getStart(source) < start && start < string.end);
    return { text, stays };
  });
  const depths = lines.flatMap(({ text, stays }) => (stays || text.trim() === '' ? [] : [text.search(/\S/)]));
  return lines.map(({ text, stays }) => (stays ? text : text.slice(Math.min(...depths)))).join('\n');
}

/** Whether Node can read it, as a method or as a function */
const isJavaScript = (text: string): boolean =>
  [`({ ${text} })`, `(${text})`].some((code) => {
    try {
      return Boolean(new Script(code));
    } catch {
      return false;
    }
  });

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
