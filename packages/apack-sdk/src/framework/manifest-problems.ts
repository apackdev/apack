// What a pack may not say of itself where no type can see it: a name that can't be one, one that every pack has already, one
// that names nothing, or one that two of its parts share. Whoever asks by such a name would get something else, or nothing,
// and nobody would hear why. What the database won't take of a pack is the database's to say, when a build asks it.
import { FEATURE_ID_PATTERN, PACK_ID_PATTERN } from '../ids/refs.ts';
import { SDK_ENTITIES, SDK_REL_KINDS, SDK_ROLES } from '../types/sdk-entities.ts';
import type { PackManifest, SettingsManifest } from './pack-manifest.ts';
import { _HOST_SERVICE_NAMES } from './service-consumption.ts';

/** What is wrong with a pack, each a sentence that names the places. Nothing when all is well */
export function manifestProblems(manifest: PackManifest): string[] {
  return [...misnamed(manifest), ...takenNames(manifest), ...unknownNames(manifest), ...saidTwice(manifest)];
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

// ── A name that can't be one ─────────────────────────────────────────────────

type NameRule = readonly [pattern: RegExp, named: string];
/** Part of a ref, `<pack>/<name>`, and of a file's name */
const DASHED: NameRule = [PACK_ID_PATTERN, 'in small letters, digits and dashes, a letter first'];
/** What a row or a message says of its kind */
const KIND: NameRule = [/^[a-z][a-z0-9_-]*$/, 'in small letters, digits, dashes and underscores, a letter first'];
/** What code writes after a dot */
const IN_CODE: NameRule = [/^[A-Za-z_$][\w$]*$/, 'in letters and digits, a letter first'];
const FEATURE: NameRule = [FEATURE_ID_PATTERN, 'in letters and digits, a small letter first'];

function misnamed(manifest: PackManifest): string[] {
  return [...namesWithRules(manifest)].flatMap(([what, name, [pattern, named]]) =>
    pattern.test(name) ? [] : [`The ${what} "${name}" has to be named ${named}`],
  );
}

function* namesWithRules({ id, features, scripts, flows, content }: PackManifest): Generator<[what: string, name: string, rule: NameRule]> {
  yield ['pack', id, DASHED];
  for (const [featureId, feature] of Object.entries(features)) {
    yield ['feature', featureId, FEATURE];
    for (const name of feature.services ?? []) yield [SHARED.services, name, IN_CODE];
    for (const part of ['steps', 'artifacts', 'blocks'] as const) {
      for (const name of namesIn(feature[part])) yield [SHARED[part], name, KIND];
    }
  }
  for (const script of scripts ?? []) yield ['script', script.id, DASHED];
  for (const flow of flows ?? []) yield ['flow', flow.id, DASHED];
  for (const kind of namesIn(content)) yield ['kind of content', kind, DASHED];
}

// ── A name every pack has already ────────────────────────────────────────────

const EVERY_PACK_HAS = {
  entities: Object.values<string>(SDK_ENTITIES),
  relations: Object.values<string>(SDK_REL_KINDS),
  roles: Object.values<string>(SDK_ROLES),
  // A pack may gather its rows' operations under `repository`, which is what the user's scripts reach them by
  services: _HOST_SERVICE_NAMES.filter((name) => name !== 'repository') as readonly string[],
} satisfies Partial<Record<keyof typeof SHARED, readonly string[]>>;

type OfTheSdk<Names> = Names[keyof Names];
/**
 * What the shipped pack's next `flows` and `pages` store, whose specs describe a pack that declares it, while the app still
 * has it for the features they replace. A name the SDK lets go of doesn't compile here any more, and the list goes with the
 * last of them
 */
const CHANGING_HANDS: ReadonlyArray<OfTheSdk<typeof SDK_ENTITIES> | OfTheSdk<typeof SDK_REL_KINDS>> = ['Flow', 'Document', 'contains'];
const isTaken = (part: keyof typeof EVERY_PACK_HAS, name: string) =>
  EVERY_PACK_HAS[part].includes(name) && !CHANGING_HANDS.some((one) => one === name);

function takenNames({ id, features }: PackManifest): string[] {
  const parts = Object.keys(EVERY_PACK_HAS) as Array<keyof typeof EVERY_PACK_HAS>;
  return [
    ...(id === 'host' ? ['The pack "host" is the app itself: pick another id'] : []),
    ...Object.entries(features).flatMap(([featureId, feature]) =>
      parts.flatMap((part) =>
        namesIn(feature[part])
          .filter((name) => isTaken(part, name))
          .map(
            (name) => `The ${SHARED[part]} "${name}" is the app's own, and every pack has it: take it out of features.${featureId}.${part}`,
          ),
      ),
    ),
  ];
}

// ── A name that names nothing ────────────────────────────────────────────────

function unknownNames({ features, contentWriters }: PackManifest): string[] {
  const stored = Object.values(features).flatMap(({ entities }) => namesIn(entities));
  return [
    ...(contentWriters ?? [])
      .filter((type) => !stored.includes(type))
      .map((type) => `contentWriters.${type} is for an entity the pack doesn't store`),
    ...Object.entries(features).flatMap(([id, { references: { types = {}, categories = {} } = {} }]) =>
      Object.entries(types)
        .filter(([, { category }]) => !Object.hasOwn(categories, category))
        .map(([type, { category }]) => `features.${id}.references.types.${type} is in the category "${category}", which isn't there`),
    ),
  ];
}

// ── A name that two parts share ──────────────────────────────────────────────

function saidTwice(manifest: PackManifest): string[] {
  const places = new Map<string, string[]>();
  for (const [said, place] of claims(manifest)) places.set(said, [...(places.get(said) ?? []), place]);
  return [...places].flatMap(([said, at]) =>
    at.length > 1 ? [`${said} ${at.length === 2 ? 'twice' : `${at.length} times`}: ${at.join(', ')}`] : [],
  );
}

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
