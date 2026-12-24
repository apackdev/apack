// The pack rule `cross-feature-imports`: how a pack's features reach each other
import * as path from 'node:path';
import ts from 'typescript';
import { packTargetOf } from '@apackdev/host/build/own-module-specifiers';
import type { SourceView } from './pack-sources.ts';
import type { PackFinding, PackPlace } from './pack-rules.ts';

/** The local names a module binds from an import, or exports without re-exporting (`export { a }`, `export default a`) */
function localNames(node: ts.Node): string[] {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (!clause) return [];
    const bindings = clause.namedBindings;
    const named = !bindings ? [] : ts.isNamespaceImport(bindings) ? [bindings.name.text] : bindings.elements.map((el) => el.name.text);
    return clause.name ? [clause.name.text, ...named] : named;
  }
  if (ts.isExportAssignment(node)) return ts.isIdentifier(node.expression) ? [node.expression.text] : [];
  if (ts.isExportDeclaration(node) && !node.moduleSpecifier && node.exportClause && ts.isNamedExports(node.exportClause)) {
    // The local is the name before `as`
    return node.exportClause.elements.map((el) => (el.propertyName ?? el.name).text);
  }
  return [];
}

/** Where `view` passes another module's exports on: `export … from '…'`, and an import whose names it exports again */
function doorSpans(view: SourceView): { start: number; end: number }[] {
  const exported = new Set(view.visit((node) => (ts.isImportDeclaration(node) ? undefined : localNames(node))).map(({ what }) => what));
  return view.visit((node) => {
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) return [''];
    if (!ts.isImportDeclaration(node)) return undefined;
    return localNames(node).some((name) => exported.has(name)) ? [''] : undefined;
  });
}

/**
 * Each import of another feature's frontend. What a feature offers the rest are its views, which `#generated/fe.ts` reads, and
 * the events its surface takes, which `#generated/events.ts` sends.
 *
 * A feature's modules outside its `fe/` may use its own frontend and not pass it on, which would be a second door. Generated
 * code imports every surface, to register it.
 */
export function crossFeatureFindings(view: SourceView, at: PackPlace): PackFinding[] {
  if (at.generated) return [];
  const root = path.resolve(view.file, ...at.inRoot.split('/').map(() => '..'));
  const ownFeature = /^features\/([^/]+)\//.exec(at.inRoot)?.[1];
  const inOwnFrontend = /^features\/[^/]+\/fe\//.test(at.inRoot);
  const doors = inOwnFrontend ? [] : doorSpans(view);
  return view.specifiers.flatMap(({ text, line, start, end }) => {
    const target = packTargetOf(at.packDir, at.imports, view.file, text);
    const into = target && /^features\/([^/]+)\/fe(?:\/.+)?$/.exec(path.relative(root, target).split(path.sep).join('/'));
    if (!into) return [];
    const passedOn = doors.some((door) => start >= door.start && end <= door.end);
    return into[1] === ownFeature && (inOwnFrontend || !passedOn) ? [] : [{ line, what: text, start, end }];
  });
}
