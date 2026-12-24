// What a pack says before any of it runs: enough to write its typed doors, which its own modules import.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { PACK_FILE } from '@apackdev/pack-format';
import { FEATURE_ID_PATTERN } from '@apackdev/sdk/ids';

/** Whether the pack at `root` is defined by a `pack.ts`, rather than declared by an `apack.json` */
export const isDefinedPack = (root: string): boolean => fs.existsSync(path.join(root, PACK_FILE));

/** A feature's folder, and which of the modules that a door reads it has */
export interface FeatureListing {
  readonly id: string;
  /** The module that has what it stores: `entities.ts`, or its `feature.ts`. None for a feature that stores nothing */
  readonly stores?: 'entities.ts' | 'feature.ts';
  /** `settings.ts`: its settings. Without one they are in `feature.ts` */
  readonly settings: boolean;
  /** `flow-events.ts`: what happens in it that flows can start on */
  readonly flowEvents: boolean;
  /** `be/contract.ts`: what its system takes, answers and sends its surface */
  readonly systemContract: boolean;
  /** `fe/contract.ts`: what its surface takes from others */
  readonly surfaceContract: boolean;
}

export interface PackListing {
  readonly id: string;
  /** The features `pack.ts` names, in the order of their ids */
  readonly features: readonly FeatureListing[];
  /** Folders with a `feature.ts` that `pack.ts` doesn't name: no part of the pack */
  readonly unlisted: readonly string[];
  /** `src/settings.ts`: the settings no feature owns, each group under its name */
  readonly settingsGroups: boolean;
  /** The names of its workers (`build.workers`) */
  readonly workers: readonly string[];
}

/** Reads the pack at `root`. Throws, naming the file, for one no pack can be */
export function listPack(root: string): PackListing {
  const has = (...file: string[]) => fs.existsSync(path.join(root, 'src', ...file));
  const { id, features, workers } = readPackText(root);
  const misnamed = features.find((name) => !FEATURE_ID_PATTERN.test(name));
  if (misnamed !== undefined) {
    throw new Error(`${PACK_FILE} names the feature "${misnamed}". A feature's id is letters and digits and starts with a small letter`);
  }
  const folders = has('features') ? fs.readdirSync(path.join(root, 'src', 'features')) : [];
  return {
    id,
    features: features.toSorted().map((feature) => ({
      id: feature,
      stores: has('features', feature, 'entities.ts')
        ? 'entities.ts'
        : declaresRows(path.join(root, 'src', 'features', feature, 'feature.ts'))
          ? 'feature.ts'
          : undefined,
      settings: has('features', feature, 'settings.ts'),
      flowEvents: has('features', feature, 'flow-events.ts'),
      systemContract: has('features', feature, 'be', 'contract.ts'),
      surfaceContract: has('features', feature, 'fe', 'contract.ts'),
    })),
    unlisted: folders.filter((folder) => !features.includes(folder) && has('features', folder, 'feature.ts')).sort(),
    settingsGroups: has('settings.ts'),
    workers,
  };
}

/**
 * Whether a `feature.ts` says that the feature stores anything. The door of the pack's data names only those: the editors of
 * the user's scripts complete from its text, which would hold each other feature's whole type.
 */
function declaresRows(file: string): boolean {
  if (!fs.existsSync(file)) return false;
  const definition = definitionIn(parsed(file), 'defineFeature');
  // A definition that isn't written out here may have anything
  if (!definition || definition.properties.some(ts.isSpreadAssignment)) return true;
  return ['entities', 'relations', 'roles', 'ranks'].some((name) => part(definition, name) !== undefined);
}

/** What `pack.ts` says of the pack in so many words */
export interface PackText {
  readonly id: string;
  readonly hostVersion?: string;
  readonly features: readonly string[];
  readonly workers: readonly string[];
  readonly checks: unknown;
}

/**
 * Reads `pack.ts` without running it: what is generated from this is imported by what it runs, and a rule that keeps a
 * pack from running has to know which rules the pack allows itself.
 */
export function readPackText(root: string): PackText {
  const source = parsed(path.join(root, PACK_FILE));
  const definition = definitionIn(source, 'definePack');
  const id = definition && textOf(part(definition, 'id'));
  if (!definition || id === undefined) {
    throw new Error(
      syntaxProblem(source.text) ?? `${PACK_FILE} has to say \`export default definePack({ id: '…' })\`, with the id written out`,
    );
  }
  const build = part(definition, 'build');
  return {
    id,
    features: namesIn(part(definition, 'features'), 'features: { calendar, boards }'),
    workers: namesIn(
      build && ts.isObjectLiteralExpression(build) ? part(build, 'workers') : undefined,
      "workers: { index: './src/index.worker.ts' }",
    ),
    hostVersion: textOf(part(definition, 'hostVersion')),
    checks: literal(part(definition, 'checks')),
  };
}

/** Where the file stops being TypeScript, if it does */
function syntaxProblem(text: string): string | undefined {
  const [found] = ts.transpileModule(text, { fileName: PACK_FILE, reportDiagnostics: true }).diagnostics ?? [];
  if (!found) return undefined;
  const { line } = ts.getLineAndCharacterOfPosition(found.file!, found.start!);
  return `${PACK_FILE}:${line + 1}: ${ts.flattenDiagnosticMessageText(found.messageText, ' ')}`;
}

/** The names an object is written with, which it may not leave to be worked out: `example` is how it says them */
function namesIn(named: ts.Expression | undefined, example: string): string[] {
  if (!named) return [];
  if (!ts.isObjectLiteralExpression(named) || !named.properties.every(isNamed)) {
    throw new Error(`${PACK_FILE} has to write these names out one by one: \`${example}\``);
  }
  return named.properties.filter(isNamed).map(nameOf);
}

const parsed = (file: string) => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

/** What the first call of `define` in a module is given, where that is written out */
const definitionIn = (node: ts.Node, define: 'definePack' | 'defineFeature'): ts.ObjectLiteralExpression | undefined =>
  ts.isCallExpression(node) && node.expression.getText() === define && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0])
    ? node.arguments[0]
    : ts.forEachChild(node, (child) => definitionIn(child, define));

type Named = ts.PropertyAssignment | ts.ShorthandPropertyAssignment;
const isNamed = (property: ts.ObjectLiteralElementLike): property is Named =>
  (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name)) || ts.isShorthandPropertyAssignment(property);
const nameOf = ({ name }: Named): string => (ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : name.getText());

function part(of: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const property = of.properties.filter(isNamed).find((candidate) => nameOf(candidate) === name);
  return property && (ts.isPropertyAssignment(property) ? property.initializer : property.name);
}

const textOf = (value: ts.Expression | undefined): string | undefined => (value && ts.isStringLiteralLike(value) ? value.text : undefined);

/** What an expression holds, when it is text, or a list or record of such */
function literal(value: ts.Expression | undefined): unknown {
  if (value && ts.isArrayLiteralExpression(value)) return value.elements.map(literal);
  if (value && ts.isObjectLiteralExpression(value)) {
    return Object.fromEntries(
      value.properties.filter(isNamed).map((property) => [nameOf(property), literal(part(value, nameOf(property)))]),
    );
  }
  return textOf(value);
}
