// What a module exports, read off its text: enough to say that a name is there, without a compiler over the whole pack.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

/** What a value is initialized to, where that is written with it */
type Exported = [name: string, value: ts.Node | undefined];

/** The values the module at `file` exports, by name. A type is none, and a file that isn't there exports none */
export function exportsOf(file: string): Map<string, ts.Node | undefined> {
  if (!fs.existsSync(file)) return new Map();
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  return new Map(source.statements.flatMap((statement) => exportedBy(statement, file)));
}

function exportedBy(statement: ts.Statement, file: string): Exported[] {
  if (ts.isExportAssignment(statement)) return [['default', statement.expression]];
  if (ts.isExportDeclaration(statement)) return statement.isTypeOnly ? [] : exportedAgainBy(statement, file);
  const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []).map(({ kind }) => kind) : [];
  if (!modifiers.includes(ts.SyntaxKind.ExportKeyword)) return [];
  if (modifiers.includes(ts.SyntaxKind.DefaultKeyword)) return [['default', undefined]];
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name, initializer }): Exported[] =>
      ts.isIdentifier(name) ? [[name.text, initializer]] : [],
    );
  }
  return (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name
    ? [[statement.name.text, undefined]]
    : [];
}

function exportedAgainBy({ exportClause, moduleSpecifier }: ts.ExportDeclaration, file: string): Exported[] {
  if (exportClause) {
    if (!ts.isNamedExports(exportClause)) return [[exportClause.name.text, undefined]];
    return exportClause.elements.filter(({ isTypeOnly }) => !isTypeOnly).map(({ name }): Exported => [name.text, undefined]);
  }
  const from = moduleSpecifier && ts.isStringLiteral(moduleSpecifier) ? moduleSpecifier.text : '';
  if (!from.startsWith('.')) return [];
  return [...exportsOf(path.resolve(path.dirname(file), from))].filter(([name]) => name !== 'default');
}
