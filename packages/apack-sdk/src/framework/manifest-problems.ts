// What a pack may not say of itself where no type can see it: two of its parts under one name. Whoever asks by that name
// would get the one that happened to come last, and nobody would hear of the other.
import type { PackManifest, SettingsManifest } from './pack-manifest.ts';

/** What is wrong with a pack, each a sentence that names the places. Nothing when all is well */
export function manifestProblems(manifest: PackManifest): string[] {
  const places = new Map<string, string[]>();
  for (const [said, place] of claims(manifest)) places.set(said, [...(places.get(said) ?? []), place]);
  return [...places].flatMap(([said, at]) =>
    at.length > 1 ? [`${said} ${at.length === 2 ? 'twice' : `${at.length} times`}: ${at.join(', ')}`] : [],
  );
}

/** The parts whose names a feature shares with every other feature of its pack */
const SHARED = {
  entities: 'entity',
  relations: 'relation',
  roles: 'role',
  ranks: 'rank',
  services: 'service',
  flowEvents: 'flow event',
  steps: 'step',
  artifacts: 'artifact',
  blocks: 'block',
} as const;

/** Everything that may be said only once, each with a place that says it */
function* claims({ features, settings, scripts, flows, textEditor }: PackManifest): Generator<[said: string, place: string]> {
  for (const [id, feature] of Object.entries(features)) {
    const at = `features.${id}`;
    for (const part of Object.keys(SHARED) as Array<keyof typeof SHARED>) {
      for (const name of namesIn(feature[part])) yield [`The ${SHARED[part]} "${name}" is declared`, `${at}.${part}`];
    }
    for (const [part, kind] of [
      ['types', 'type'],
      ['categories', 'category'],
    ] as const) {
      for (const name of namesIn(feature.references?.[part]))
        yield [`The reference ${kind} "${name}" is declared`, `${at}.references.${part}`];
    }
    if (feature.search) {
      yield [`The ask "search" of ${id} is answered`, `${at}.search`];
      if (feature.commands?.includes('search')) yield [`The ask "search" of ${id} is answered`, `${at}.commands`];
    }
    if (feature.attention) {
      yield [`The view "attention" of ${id} is declared`, `${at}.attention`];
      if (feature.views?.includes('attention')) yield [`The view "attention" of ${id} is declared`, `${at}.views`];
    }
    if (feature.designation !== undefined) yield [`The designation "${feature.designation}" is declared`, at];
    if (feature.surface?.default) yield ['The surface that opens first is declared', at];
    for (const type of feature.surface?.opens ?? []) yield [`The surface that opens a ${type} is declared`, at];
    for (const [index, { id: entry, title }] of (feature.surface?.palette ?? []).entries())
      yield [`The palette entry "${entry}" of ${id} is declared`, `${at}.surface.palette[${index}] ("${title}")`];
    yield* fieldsShown(id, `${at}.settingsLayout`, feature.settings);
  }
  for (const [group, page] of Object.entries(settings ?? {})) yield* fieldsShown(group, `settings.${group}.layout`, page);
  for (const [index, { id, label }] of (scripts ?? []).entries())
    yield [`The script "${id}" is declared`, `scripts[${index}] ("${label}")`];
  for (const [index, { id, label }] of (flows ?? []).entries()) yield [`The flow "${id}" is declared`, `flows[${index}] ("${label}")`];
  for (const [group, { extensions }] of Object.entries(textEditor ?? {})) {
    for (const name of extensions ?? []) yield [`The text editor's extension "${name}" is declared`, `textEditor.${group}.extensions`];
  }
}

function* fieldsShown(owner: string, at: string, page: SettingsManifest | undefined): Generator<[string, string]> {
  for (const [index, part] of (page?.layout ?? []).entries()) {
    for (const field of 'fields' in part ? part.fields : []) yield [`The setting "${field}" of ${owner} is shown`, `${at}[${index}]`];
  }
}

const namesIn = (part: readonly string[] | object | undefined): readonly string[] =>
  Array.isArray(part) ? (part as readonly string[]) : Object.keys(part ?? {});
