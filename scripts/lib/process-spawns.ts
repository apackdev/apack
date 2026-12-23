// What a module of the tests imports to start a process, read from its syntax tree.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

/** However the module is spelled */
const CHILD_PROCESS = new Set(['node:child_process', 'child_process']);

/** Every `.ts` under a directory — the whole tree, not only its specs: a support module is where a spawn hides */
export function tsFilesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? tsFilesUnder(full) : entry.name.endsWith('.ts') ? [full] : [];
  });
}

/**
 * The synchronous `child_process` exports a file imports (`execFileSync`, `spawnSync`, `execSync`), by their
 * exported name — so an alias cannot hide one. Asked of the import rather than the calls, because importing
 * one is already the decision to block the worker.
 */
export function syncSpawnImportsIn(absFile: string): string[] {
  const source = ts.createSourceFile(absFile, fs.readFileSync(absFile, 'utf-8'), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement)
      || !ts.isStringLiteral(statement.moduleSpecifier)
      || !CHILD_PROCESS.has(statement.moduleSpecifier.text)
    )
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const exported = (element.propertyName ?? element.name).text;
      if (exported.endsWith('Sync')) found.push(exported);
    }
  }
  return found;
}
