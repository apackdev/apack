// The two pack rules about how a pack's features reach each other: `cross-feature-imports` and `contract-leaves`
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { isDefinedPack } from '@apackdev/pack-build';
import { packTargetOf } from '@apackdev/host/build/own-module-specifiers';
import { readSubpathImports } from '@apackdev/host/build/subpath-imports';
import { readSource, type SourceView } from './pack-sources.ts';
import type { PackFinding, PackPlace, PackWideFinding } from './pack-rules.ts';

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
 * Each import of another feature's frontend. What a feature offers the rest is its surface's contract: the state it publishes,
 * which `#generated/fe` reads, and the events it takes, which `#generated/events` sends.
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

/** The file a path without an extension names: itself, `<path>.ts`, or `<path>/index.ts` */
const sourceFile = (base: string): string | undefined =>
  [base, `${base}.ts`, path.join(base, 'index.ts')].find((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile());

/**
 * The generated modules that codegen writes from the contracts (`system-specs`, `events`, `fe`), and those that import the
 * actors (`pack-entry`, `state`, and their halves for the frontend). `generated-behind-contract.spec.ts` asks codegen for them.
 */
export const GENERATED_BEHIND_A_CONTRACT = ['system-specs', 'events', 'fe', 'pack-entry', 'pack-entry-fe', 'state', 'state-fe'];

/** A pack's contracts, and the definitions of its actors as far as it names them: by its manifest, or by where they are */
function contractsOf(packDir: string): { contracts: string[]; actors: Set<string> } {
  const manifest = path.join(packDir, 'apack.json');
  if (fs.existsSync(manifest)) {
    const { features = {} } = JSON.parse(fs.readFileSync(manifest, 'utf-8')) as {
      features?: Record<string, { surface?: { contract?: string; state?: string }; system?: { contract?: string; entry?: string } }>;
    };
    /** A `"path"` or a `"path#Export"`, as a file */
    const files = (named: (string | undefined)[]) =>
      named.flatMap((target) => (target && sourceFile(path.join(packDir, target.split('#')[0]!))) || []);
    const all = Object.values(features);
    return {
      contracts: files(all.flatMap(({ surface, system }) => [surface?.contract, system?.contract])),
      actors: new Set(files(all.flatMap(({ surface, system }) => [surface?.state, system?.entry]))),
    };
  }
  const features = path.join(packDir, 'src', 'features');
  const contracts = (fs.existsSync(features) ? fs.readdirSync(features) : [])
    .flatMap((feature) => ['be', 'fe'].map((half) => path.join(features, feature, half, 'contract.ts')))
    .filter((file) => fs.existsSync(file));
  return { contracts, actors: new Set() };
}

/**
 * Each import by which a contract reaches an actor, another feature, or generated code beyond `types` and `ears`.
 *
 * Codegen reads a contract as a declared type, to write `#generated/events`, which both actors import. A contract from which
 * an actor can be reached closes that circle. Where the type it reads goes through the machine's own it is `any`, codegen
 * refuses it, and since what it would have written is never there the pack never builds again. Elsewhere every build reads
 * all machines and all they import, for nothing. So a pack can't leave this rule out.
 *
 * What a contract imports itself is held to more than what it reaches through that: a module of its feature may use the
 * other generated modules, the repository's for one.
 */
export function contractLeafFindings(packDir: string): PackWideFinding[] {
  // Nothing but the type checker reads the contracts of a pack that has a `pack.ts`, and it refuses a circle itself
  if (isDefinedPack(packDir)) return [];
  const src = path.join(packDir, 'src');
  const imports = readSubpathImports(packDir);
  const { contracts, actors } = contractsOf(packDir);
  const inSource = (file: string) => path.relative(src, file).split(path.sep).join('/');
  const featureOf = (file: string) => /^features\/([^/]+)\//.exec(inSource(file))?.[1];

  return contracts.flatMap((contract) => {
    const found: PackWideFinding[] = [];
    const seen = new Set<string>();
    const walk = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const itself = file === contract;
      for (const { text: specifier, line } of readSource(file).specifiers) {
        const generated = /^#generated\/(.+?)(?:\.(?:ts|js))?$/.exec(specifier)?.[1];
        const named = generated === undefined ? packTargetOf(packDir, imports, file, specifier) : undefined;
        const target = named && sourceFile(named);
        const feature = target && featureOf(target);
        const refused =
          generated !== undefined
            ? itself
              ? !['types', 'ears'].includes(generated)
              : GENERATED_BEHIND_A_CONTRACT.includes(generated)
            : target !== undefined
              && (actors.has(target)
                || (itself && feature !== undefined && feature !== featureOf(contract))
                // An actor by the name its file has in every pack: said here, the finding is the import and not what it leads to
                || (itself && /(?:^|\/)(?:state|system)\.ts$/.test(inSource(target))));
        if (refused) {
          found.push({
            what: specifier,
            at: { file: path.relative(packDir, file), line },
            ...(!itself && { from: path.relative(packDir, contract) }),
          });
        } else if (target !== undefined) walk(target);
      }
    };
    walk(contract);
    return found;
  });
}
