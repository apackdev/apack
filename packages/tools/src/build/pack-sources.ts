// Reading a pack's sources: the files, a component's script blocks, and every module they name. One reader for every rule in
// `pack-rules.ts`. It is a parser because text can't tell an import from the same words in a comment or in a template.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { parse as parseSfc } from 'vue/compiler-sfc';

/** TypeScript, components, and JavaScript, which a pack may be written in. A `.d.ts` declares, and imports nothing of the pack's */
const SOURCE_FILE = /(?<!\.d)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$|\.vue$/;

/** Every source file under `dir`, but for dependencies, build output and what `skip` names by its entry's name */
export function* sourceFiles(dir: string, skip: (entryName: string) => boolean = () => false): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || skip(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full, skip);
    else if (entry.isFile() && SOURCE_FILE.test(entry.name)) yield full;
  }
}

/** The module a static import or export, or a dynamic import(), names */
export function moduleOf(node: ts.Node): string | undefined {
  const literal =
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
        ? node.arguments[0]
        : undefined;
  return literal && ts.isStringLiteralLike(literal) ? literal.text : undefined;
}

/** Calls whose first argument is a module path */
const MODULE_PATH_CALLS = /^(require|require\.resolve|(vi|jest)\.(mock|doMock|unmock|importActual|importMock))$/;

/** The text that names a module at this node, in every form that names one */
function specifierAt(node: ts.Node, source: ts.SourceFile): ts.StringLiteralLike | undefined {
  const named =
    ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
        ? node.moduleReference.expression
        : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
          ? node.argument.literal
          : ts.isCallExpression(node)
              && (node.expression.kind === ts.SyntaxKind.ImportKeyword || MODULE_PATH_CALLS.test(node.expression.getText(source)))
            ? node.arguments[0]
            : undefined;
  return named && ts.isStringLiteralLike(named) ? named : undefined;
}

/** Where in the file something is: its line, and its first and last character */
interface Span {
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

/** A file, read and parsed once */
export interface SourceView {
  readonly file: string;
  readonly code: string;
  /** Every module it names, with the place of the name inside its quotes */
  readonly specifiers: readonly ({ readonly text: string } & Span)[];
  /** `rule` returns what it found at a node, or nothing. Each finding has the node's place in the file */
  visit(rule: (node: ts.Node, source: ts.SourceFile) => string[] | undefined): ({ readonly what: string } & Span)[];
}

/** By absolute path and never read again: a command reads each file once and exits. A test that writes a path twice resets it */
const views = new Map<string, SourceView>();

export function resetSourceCache(): void {
  views.clear();
}

/** A file's code: the whole file, or a component's `<script>` blocks, each with the line and the character it starts at */
function codeBlocks(file: string, code: string): { content: string; line: number; start: number }[] {
  if (!file.endsWith('.vue')) return [{ content: code, line: 0, start: 0 }];
  const { script, scriptSetup } = parseSfc(code, { filename: file }).descriptor;
  return [script, scriptSetup]
    .filter((block) => block !== null)
    .map(({ content, loc }) => ({ content, line: loc.start.line - 1, start: loc.start.offset }));
}

export function readSource(file: string): SourceView {
  const seen = views.get(file);
  if (seen) return seen;
  const code = fs.readFileSync(file, 'utf-8');
  const kind = /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const blocks = codeBlocks(file, code).map((block) => ({
    ...block,
    source: ts.createSourceFile(file, block.content, ts.ScriptTarget.Latest, true, kind),
  }));
  /** What `at` finds at each node of the file, with the node it finds it at */
  const collect = <T>(at: (node: ts.Node, source: ts.SourceFile) => readonly { node: ts.Node; found: T }[]): (T & Span)[] => {
    const all: (T & Span)[] = [];
    for (const { source, line, start } of blocks) {
      const walk = (visited: ts.Node): void => {
        for (const { node, found } of at(visited, source)) {
          const from = node.getStart(source);
          all.push({
            ...found,
            line: source.getLineAndCharacterOfPosition(from).line + 1 + line,
            start: from + start,
            end: node.getEnd() + start,
          });
        }
        ts.forEachChild(visited, walk);
      };
      walk(source);
    }
    return all.sort((a, b) => a.line - b.line);
  };
  const view: SourceView = {
    file,
    code,
    specifiers: collect((visited, source) => {
      const node = specifierAt(visited, source);
      return node ? [{ node, found: { text: node.text } }] : [];
    }).map((found) => ({ ...found, start: found.start + 1, end: found.end - 1 })),
    visit: (rule) => collect((node, source) => (rule(node, source) ?? []).map((what) => ({ node, found: { what } }))),
  };
  views.set(file, view);
  return view;
}
