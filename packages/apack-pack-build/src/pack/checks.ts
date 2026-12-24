// What a pack's definition says, against the files it says it of. A definition only names its frontend modules, and the
// typed doors find what a feature has by the names it is exported under. A slip in either would otherwise show in a
// generated file, or as a page that doesn't load.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import type { AnyFeature, FilePath, Pack } from '@apackdev/sdk/define';
import type { FrontendModule } from '@apackdev/sdk/framework';
import { exportsOf } from './exports.ts';
import { listPack, type FeatureListing } from './listing.ts';
import { moduleFile, packPath } from './paths.ts';

/** What has to change before the pack can be built, each as a sentence that names the file */
export function definitionProblems(root: string, pack: Pack, modules: readonly FrontendModule[]): string[] {
  const { features: listed } = listPack(root);
  const { features, settings = {} } = pack.definition;
  const isInItsFolder = ({ id }: FeatureListing) => {
    const { file } = features[id];
    return file !== undefined && path.relative(root, file) === path.normalize(featureFile(id));
  };
  return [
    ...listed.filter((feature) => !isInItsFolder(feature)).map(({ id }) => `The feature ${id} has to be in ${featureFile(id)}`),
    ...listed.filter(isInItsFolder).flatMap((feature) => nameProblems(root, feature, features[feature.id])),
    ...missingExports(root, 'src/settings.ts', Object.keys(settings)),
    ...namedFiles(root, pack, modules).flatMap((named) => fileProblems(root, named)),
  ];
}

const featureFile = (id: string, file = 'feature.ts') => `src/features/${id}/${file}`;

/** What the doors look for in a feature's modules and don't find, or find and the feature doesn't have */
function nameProblems(root: string, { id, ...has }: FeatureListing, { definition }: AnyFeature): string[] {
  const { entities = {}, relations, roles, ranks, settings, flowEvents } = definition;
  const storedIn = featureFile(id, has.stores ?? 'feature.ts');
  const beside = { relations, roles, ranks };
  const unlisted = [...exportsOf(path.join(root, storedIn))].filter(([name, value]) => isEntity(value) && !Object.hasOwn(entities, name));
  return [
    ...missingExports(root, featureFile(id), [id]),
    ...missingExports(root, storedIn, [
      ...Object.keys(entities),
      ...Object.keys(beside).filter((name) => beside[name as keyof typeof beside] !== undefined),
    ]),
    ...missingExports(root, featureFile(id, 'settings.ts'), has.settings && settings ? ['settings'] : []),
    ...missingExports(root, featureFile(id, 'flow-events.ts'), flowEvents ? ['flowEvents'] : []),
    ...(has.flowEvents && !flowEvents
      ? [`${featureFile(id)} doesn't list the \`flowEvents\` of ${featureFile(id, 'flow-events.ts')}`]
      : []),
    ...unlisted.map(([name]) => `${storedIn} exports the entity ${name}, and ${featureFile(id)} doesn't list it in \`entities\``),
  ];
}

function missingExports(root: string, file: string, names: readonly string[]): string[] {
  const exported = exportsOf(path.join(root, file));
  return names
    .filter((name) => !exported.has(name))
    .map((name) => `${file} has to export \`${name}\`, which is how the rest of the pack finds it`);
}

const isEntity = (value: ts.Node | undefined): boolean =>
  value !== undefined && ts.isCallExpression(value) && ts.isIdentifier(value.expression) && value.expression.text === 'entity';

interface NamedFile {
  /** Where the definition names it: `features.<id>.surface.page` */
  readonly at: string;
  /** From the pack's root */
  readonly file: string;
  /** It is taken by its default export */
  readonly isModule: boolean;
}

/** Every file and folder a definition names by its path */
function namedFiles(root: string, pack: Pack, modules: readonly FrontendModule[]): NamedFile[] {
  const { content = {}, documents, help, dsl = {}, build } = pack.definition;
  const fromPack = (at: string, named: FilePath): NamedFile => ({ at, file: packPath(root, pack, named), isModule: false });
  return [
    ...modules.map((module) => ({ at: module.at.join('.'), file: moduleFile(root, module), isModule: true })),
    ...Object.entries(content).map(([key, source]) => fromPack(`content.${key}`, typeof source === 'string' ? source : source.path)),
    ...(documents ? [fromPack('documents', documents)] : []),
    ...(help ? [fromPack('help', help)] : []),
    ...Object.entries(dsl).map(([name, { entry }]) => fromPack(`dsl.${name}`, entry)),
    ...Object.entries(build?.workers ?? {}).map(([name, entry]) => fromPack(`build.workers.${name}`, entry)),
  ];
}

function fileProblems(root: string, { at, file, isModule }: NamedFile): string[] {
  if (file.startsWith('../')) return [`${at} names ${file}, which is outside the pack`];
  if (!fs.existsSync(path.join(root, file))) return [`${at} names ${file}, which doesn't exist`];
  return isModule && file.endsWith('.ts') && !exportsOf(path.join(root, file)).has('default')
    ? [`${at} names ${file}, which has no default export`]
    : [];
}
