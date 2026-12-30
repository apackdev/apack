// What a pack may not say of itself where no type can see it: a name that can't be one, one that every pack has already, one
// that names nothing, or one that two of its parts share. Whoever asks by such a name would get something else, or nothing,
// and nobody would hear why. What the database won't take of a pack is the database's to say, when a build asks it.
import { FEATURE_ID_PATTERN, PACK_ID_PATTERN } from '../ids/refs.ts';
import { MIGRATION_TARGET_PATTERN } from './pack-registration.ts';
import { _HOST_SERVICE_NAMES } from '../services/names.ts';
import { _WINDOW_VIEWS, type PackManifest } from './pack-manifest.ts';
import type { SettingsDefinition } from './settings-definition.ts';

/** @internal What is wrong with a pack, each a sentence that names the places. Nothing when all is well */
export function _manifestProblems(manifest: PackManifest): string[] {
  return [...misnamed(manifest), ...takenNames(manifest), ...unknownNames(manifest), ...saidTwice(manifest)];
}

/** The parts whose names a feature shares with every other feature of its pack */
const SHARED = {
  entities: 'entity',
  relations: 'relation',
  services: 'service',
  flowEvents: 'flow event',
  steps: 'step',
  artifacts: 'artifact',
  blocks: 'block',
} as const;
const REFERENCES = [
  ['types', 'type'],
  ['categories', 'category'],
] as const;

// ── A name that can't be one ─────────────────────────────────────────────────

type NameRule = readonly [pattern: RegExp, named: string];
/** Part of a ref, `<pack>/<name>`, and of a file's name */
const DASHED: NameRule = [PACK_ID_PATTERN, 'in small letters, digits and dashes, a letter first'];
/** What a row or a message says of its kind */
const KIND: NameRule = [/^[a-z][a-z0-9_-]*$/, 'in small letters, digits, dashes and underscores, a letter first'];
/** What code writes after a dot */
const IN_CODE: NameRule = [/^[A-Za-z_$][\w$]*$/, 'in letters and digits, a letter first'];
const FEATURE: NameRule = [FEATURE_ID_PATTERN, 'in letters and digits, a small letter first'];
const TARGET: NameRule = [MIGRATION_TARGET_PATTERN, 'after the version it comes with, as 1.2.0 is'];

function misnamed(manifest: PackManifest): string[] {
  return [...namesWithRules(manifest)].flatMap(([what, name, [pattern, named]]) =>
    pattern.test(name) ? [] : [`The ${what} "${name}" has to be named ${named}`],
  );
}

function* namesWithRules(manifest: PackManifest): Generator<[what: string, name: string, rule: NameRule]> {
  const { id, features, settings, scripts, flows, content, migrations = {} } = manifest;
  yield ['pack', id, DASHED];
  for (const [featureId, feature] of Object.entries(features)) {
    yield ['feature', featureId, FEATURE];
    for (const name of feature.services ?? []) yield [SHARED.services, name, IN_CODE];
    for (const name of namesIn(feature.steps)) yield [SHARED.steps, name, DASHED];
    for (const part of ['artifacts', 'blocks'] as const) {
      for (const name of namesIn(feature[part])) yield [SHARED[part], name, KIND];
    }
    for (const [part, kind] of REFERENCES) {
      for (const name of namesIn(feature.references?.[part])) yield [`reference ${kind}`, name, KIND];
    }
  }
  for (const group of namesIn(settings)) yield ['settings group', group, FEATURE];
  for (const script of scripts ?? []) yield ['script', script.id, DASHED];
  for (const flow of flows ?? []) yield ['flow', flow.id, DASHED];
  for (const kind of namesIn(content)) yield ['kind of content', kind, DASHED];
  for (const line of Object.values(migrations)) for (const target of namesIn(line)) yield ['migration', target, TARGET];
}

// ── A name every pack has already ────────────────────────────────────────────

const APP_SERVICES: readonly string[] = _HOST_SERVICE_NAMES;

const takenNames = ({ id, features }: PackManifest): string[] => [
  ...(id === 'host' ? ['The pack "host" is the app itself: pick another id'] : []),
  ...Object.entries(features).flatMap(([featureId, { services }]) =>
    namesIn(services)
      .filter((name) => APP_SERVICES.includes(name))
      .map((name) => `The service "${name}" is the app's own, and every pack has it: take it out of features.${featureId}.services`),
  ),
];

// ── A name that names nothing ────────────────────────────────────────────────

function unknownNames(manifest: PackManifest): string[] {
  const { features, content } = manifest;
  const stored = new Set(Object.values(features).flatMap(({ entities }) => namesIn(entities)));
  return [
    ...Object.entries(content ?? {}).flatMap(([kind, { entities }]) =>
      entities.filter((type) => !stored.has(type)).map((type) => `content.${kind} becomes ${type}, an entity the pack doesn't store`),
    ),
    ...Object.entries(features).flatMap(([id, { references: { types = {}, categories = {} } = {} }]) =>
      Object.entries(types)
        .filter(([, { category }]) => !Object.hasOwn(categories, category))
        .map(([type, { category }]) => `features.${id}.references.types.${type} is in the category "${category}", which isn't there`),
    ),
    ...settingsShown(manifest)
      .filter(({ isThere }) => !isThere)
      .map(({ name, at }) => `${at} shows "${name}", which is no setting of it`),
  ];
}

/** The settings that parts of the pages show, each with whose it is, where it is named and whether there is one */
function settingsShown({ features, settings = {} }: PackManifest) {
  const shownBy = (owner: string, at: string, { layout = [], schema }: SettingsDefinition) =>
    layout.flatMap(({ fields = [] }, index) =>
      fields.map((name) => ({
        owner,
        name,
        at: `${at}[${index}]`,
        isThere: Object.hasOwn(schema.properties ?? {}, name),
      })),
    );
  return [
    ...Object.entries(features).flatMap(([id, feature]) =>
      feature.settings ? shownBy(id, `features.${id}.settingsLayout`, feature.settings) : [],
    ),
    ...Object.entries(settings).flatMap(([group, page]) => shownBy(group, `settings.${group}.layout`, page)),
  ];
}

// ── A name that two parts share ──────────────────────────────────────────────

function saidTwice(manifest: PackManifest): string[] {
  return [...Map.groupBy(claims(manifest), ([said]) => said)].flatMap(([said, at]) =>
    at.length > 1 ? [`${said} ${at.length === 2 ? 'twice' : `${at.length} times`}: ${at.map(([, place]) => place).join(', ')}`] : [],
  );
}

/** Everything that may be said only once, each with a place that says it */
function* claims(manifest: PackManifest): Generator<[said: string, place: string]> {
  const { features, scripts, flows, textEditor } = manifest;
  for (const [id, feature] of Object.entries(features)) {
    const at = `features.${id}`;
    for (const part of Object.keys(SHARED) as Array<keyof typeof SHARED>) {
      for (const name of namesIn(feature[part])) yield [`The ${SHARED[part]} "${name}" is declared`, `${at}.${part}`];
    }
    for (const [type, { shortCode }] of Object.entries(feature.entities ?? {}))
      if (shortCode) yield [`The short code "${shortCode}" is declared`, `${at}.entities.${type}`];
    for (const [part, kind] of REFERENCES) {
      for (const name of namesIn(feature.references?.[part]))
        yield [`The reference ${kind} "${name}" is declared`, `${at}.references.${part}`];
    }
    if (feature.search) {
      yield [`The ask "search" of ${id} is answered`, `${at}.search`];
      if (feature.commands?.includes('search')) yield [`The ask "search" of ${id} is answered`, `${at}.commands`];
    }
    for (const view of _WINDOW_VIEWS) {
      if (!feature[view]) continue;
      yield [`The view "${view}" of ${id} is declared`, `${at}.${view}`];
      if (feature.views?.includes(view)) yield [`The view "${view}" of ${id} is declared`, `${at}.views`];
    }
    if (feature.designation !== undefined) yield [`The designation "${feature.designation}" is declared`, at];
    if (feature.surface?.default) yield ['The surface that opens first is declared', at];
    if (feature.surface) yield [`The icon of the settings of ${id} is declared`, `${at}.surface`];
    if (feature.settings?.icon) yield [`The icon of the settings of ${id} is declared`, `${at}.settingsIcon`];
    for (const type of feature.surface?.opens ?? []) yield [`The surface that opens a ${type} is declared`, at];
    for (const [index, { id: entry, title }] of (feature.surface?.palette ?? []).entries())
      yield [`The palette entry "${entry}" of ${id} is declared`, `${at}.surface.palette[${index}] ("${title}")`];
  }
  for (const { owner, name, at } of settingsShown(manifest)) yield [`The setting "${name}" of ${owner} is shown`, at];
  for (const [index, { id, label }] of (scripts ?? []).entries())
    yield [`The script "${id}" is declared`, `scripts[${index}] ("${label}")`];
  for (const [index, { id, label }] of (flows ?? []).entries()) yield [`The flow "${id}" is declared`, `flows[${index}] ("${label}")`];
  for (const [group, { extensions }] of Object.entries(textEditor ?? {})) {
    for (const name of extensions ?? []) yield [`The text editor's extension "${name}" is declared`, `textEditor.${group}.extensions`];
  }
}

const namesIn = (part: readonly string[] | object | undefined): readonly string[] =>
  Array.isArray(part) ? (part as readonly string[]) : Object.keys(part ?? {});
