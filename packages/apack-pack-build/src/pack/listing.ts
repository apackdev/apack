// What a pack says before any of it runs: enough to write its typed doors, which its own modules import.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { PACK_FILE } from '@apackdev/pack-format';
import { FEATURE_ID_PATTERN } from '@apackdev/sdk/ids';

/** A feature's folder, and which of the modules that a door reads it has */
export interface FeatureListing {
  readonly id: string;
  /** `entities.ts`: what it stores. Without one that is in `feature.ts` */
  readonly entities: boolean;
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
}

/** Reads the pack at `root`. Throws, naming the file, for one no pack can be */
export function listPack(root: string): PackListing {
  const has = (...file: string[]) => fs.existsSync(path.join(root, 'src', ...file));
  const { id, features } = readPackText(root);
  const misnamed = features.find((name) => !FEATURE_ID_PATTERN.test(name));
  if (misnamed !== undefined) {
    throw new Error(`${PACK_FILE} names the feature "${misnamed}". A feature's id is letters and digits and starts with a small letter`);
  }
  const folders = has('features') ? fs.readdirSync(path.join(root, 'src', 'features')) : [];
  return {
    id,
    features: features.toSorted().map((feature) => ({
      id: feature,
      entities: has('features', feature, 'entities.ts'),
      settings: has('features', feature, 'settings.ts'),
      flowEvents: has('features', feature, 'flow-events.ts'),
      systemContract: has('features', feature, 'be', 'contract.ts'),
      surfaceContract: has('features', feature, 'fe', 'contract.ts'),
    })),
    unlisted: folders.filter((folder) => !features.includes(folder) && has('features', folder, 'feature.ts')).sort(),
    settingsGroups: has('settings.ts'),
  };
}

/** What `pack.ts` says of the pack in so many words */
export interface PackText {
  readonly id: string;
  readonly features: readonly string[];
  readonly checks: unknown;
}

/**
 * Reads `pack.ts` without running it: what is generated from this is imported by what it runs, and a rule that keeps a
 * pack from running has to know which rules the pack allows itself.
 */
export function readPackText(root: string): PackText {
  const source = ts.createSourceFile(PACK_FILE, fs.readFileSync(path.join(root, PACK_FILE), 'utf8'), ts.ScriptTarget.Latest, true);
  const definition = definitionIn(source);
  const id = definition && literal(part(definition, 'id'));
  if (!definition || typeof id !== 'string') {
    throw new Error(`${PACK_FILE} has to say \`export default definePack({ id: '…' })\`, with the id written out`);
  }
  const features = part(definition, 'features');
  if (!features || !ts.isObjectLiteralExpression(features) || !features.properties.every(isNamed)) {
    throw new Error(`${PACK_FILE} has to name its features one by one: \`features: { notes, boards }\``);
  }
  return { id, features: features.properties.filter(isNamed).map(nameOf), checks: literal(part(definition, 'checks')) };
}

const definitionIn = (node: ts.Node): ts.ObjectLiteralExpression | undefined =>
  ts.isCallExpression(node)
  && node.expression.getText() === 'definePack'
  && node.arguments[0]
  && ts.isObjectLiteralExpression(node.arguments[0])
    ? node.arguments[0]
    : ts.forEachChild(node, definitionIn);

type Named = ts.PropertyAssignment | ts.ShorthandPropertyAssignment;
const isNamed = (property: ts.ObjectLiteralElementLike): property is Named =>
  (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(property.name)) || ts.isShorthandPropertyAssignment(property);
const nameOf = ({ name }: Named): string => (ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : name.getText());

function part(of: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const property = of.properties.filter(isNamed).find((candidate) => nameOf(candidate) === name);
  return property && (ts.isPropertyAssignment(property) ? property.initializer : property.name);
}

/** What an expression holds, when it is text, or a list or record of such */
function literal(value: ts.Expression | undefined): unknown {
  if (!value) return undefined;
  if (ts.isStringLiteralLike(value)) return value.text;
  if (ts.isArrayLiteralExpression(value)) return value.elements.map(literal);
  if (ts.isObjectLiteralExpression(value)) {
    return Object.fromEntries(
      value.properties.filter(isNamed).map((property) => [nameOf(property), literal(part(value, nameOf(property)))]),
    );
  }
  return undefined;
}
