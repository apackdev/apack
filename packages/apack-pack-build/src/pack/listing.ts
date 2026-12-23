// What a pack's folders say before any of it runs: enough to write its typed doors, which its own modules import.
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
  /** In the order of their names */
  readonly features: readonly FeatureListing[];
  /** `src/settings.ts`: the settings no feature owns, each group under its name */
  readonly settingsGroups: boolean;
}

/** Reads the folders of the pack at `root`. Throws, naming the file, for one no pack can have */
export function listPack(root: string): PackListing {
  const has = (...file: string[]) => fs.existsSync(path.join(root, 'src', ...file));
  const folders = has('features') ? fs.readdirSync(path.join(root, 'src', 'features')) : [];
  const ids = folders.filter((folder) => has('features', folder, 'feature.ts')).sort();
  const misnamed = ids.find((id) => !FEATURE_ID_PATTERN.test(id));
  if (misnamed !== undefined) {
    throw new Error(`src/features/${misnamed}: a feature's folder is its id, which is letters and digits and starts with a small letter`);
  }
  return {
    id: packIdIn(root),
    features: ids.map((id) => ({
      id,
      entities: has('features', id, 'entities.ts'),
      settings: has('features', id, 'settings.ts'),
      flowEvents: has('features', id, 'flow-events.ts'),
      systemContract: has('features', id, 'be', 'contract.ts'),
      surfaceContract: has('features', id, 'fe', 'contract.ts'),
    })),
    settingsGroups: has('settings.ts'),
  };
}

/** The id `pack.ts` gives the pack. It is read from the text, since what is generated from it is imported by what `pack.ts` runs */
function packIdIn(root: string): string {
  const source = ts.createSourceFile(PACK_FILE, fs.readFileSync(path.join(root, PACK_FILE), 'utf8'), ts.ScriptTarget.Latest, true);
  const find = (node: ts.Node): string | undefined => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'definePack' && node.arguments[0] !== undefined) {
      const [definition] = node.arguments;
      const id = ts.isObjectLiteralExpression(definition)
        ? definition.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText() === 'id')
        : undefined;
      if (id && ts.isPropertyAssignment(id) && ts.isStringLiteralLike(id.initializer)) return id.initializer.text;
    }
    return ts.forEachChild(node, find);
  };
  const id = find(source);
  if (id === undefined) throw new Error(`${PACK_FILE} has to say \`export default definePack({ id: '…' })\`, with the id written out`);
  return id;
}
