/**
 * Which imported functions a file actually calls, read from its syntax tree.
 *
 * **A binding, never a bare name.** A call only counts where the name was imported in that file, so a local
 * helper that happens to share it is not one, and an import with no call is none.
 *
 * Three things it does not see, all cheaper to record than to detect: `require()`, a dynamic
 * `await import()`, and a re-export, whose caller binds the name from somewhere else.
 */
import * as fs from 'node:fs';
import ts from 'typescript';

/** Which bindings to count, and from where. An empty query counts every imported call in the file. */
export interface CallQuery {
  /**
   * Only bindings imported from one of these specifiers, as written.
   *
   * For a module where every export is the thing being looked for — `child_process` and its spawners — this
   * is the whole question, and no name has to be listed.
   */
  readonly fromModules?: ReadonlySet<string>;
}

/** What a file bound from the modules in scope: names callable directly, and namespaces callable through */
function boundFrom(source: ts.SourceFile, fromModules?: ReadonlySet<string>): { names: Set<string>; namespaces: Set<string> } {
  const names = new Set<string>();
  const namespaces = new Set<string>();
  source.forEachChild((node) => {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
    if (fromModules !== undefined && !fromModules.has(node.moduleSpecifier.text)) return;
    const bindings = node.importClause?.namedBindings;
    // `import { execFileSync }` and `import { execFileSync as run }` alike: the local name is what is called
    if (bindings !== undefined && ts.isNamedImports(bindings)) for (const element of bindings.elements) names.add(element.name.text);
    if (bindings !== undefined && ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    // A default import of a CJS module is the namespace under another name
    if (node.importClause?.name !== undefined) namespaces.add(node.importClause.name.text);
  });
  return { names, namespaces };
}

/**
 * The matching calls in one file, each as the name it was called through (`execFileSync`, `cp.spawn`).
 *
 * Empty for a file that imports and never calls, which is the answer the text check could not give.
 */
export function importedCallsIn(absFile: string, query: CallQuery = {}): string[] {
  const source = ts.createSourceFile(absFile, fs.readFileSync(absFile, 'utf-8'), ts.ScriptTarget.Latest, true);
  const { names, namespaces } = boundFrom(source, query.fromModules);
  if (names.size === 0 && namespaces.size === 0) return [];
  const calls: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && names.has(callee.text)) calls.push(callee.text);
      else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && namespaces.has(callee.expression.text))
        calls.push(`${callee.expression.text}.${callee.name.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}
