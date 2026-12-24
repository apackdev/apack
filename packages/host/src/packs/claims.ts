// The names that every pack shares with all others. A row, a message or a script says a type or a service by its name alone,
// so among the packs that are switched on a name is one pack's. What a pack claims is in its manifest: one whose names are
// taken is refused before any of its code runs, and before it takes the place of a build that works.
import type { CatalogPack, FeatureManifest, PackManifest } from '@apackdev/sdk/framework';
import { resolveName } from '@apackdev/sdk/define';
import { HOST_ENTITY_TYPES } from '../app-state/index.ts';

type Claim = readonly [name: string, by: string];

/** The parts of a feature that are nothing but names, or have one for a key */
const PARTS = [
  ['entities', 'Entity type'],
  ['relations', 'Relation kind'],
  ['roles', 'Role'],
  ['ranks', 'Rank index'],
  ['services', 'Service'],
  ['flowEvents', 'Flow event'],
  ['artifacts', 'Artifact'],
  ['blocks', 'Block'],
] as const satisfies ReadonlyArray<readonly [keyof FeatureManifest, string]>;

const namesIn = (part: readonly string[] | object | undefined): readonly string[] =>
  Array.isArray(part) ? (part as readonly string[]) : Object.keys(part ?? {});

function* claimsOf({ id, features, dsl, textEditor, appExtensions }: PackManifest): Generator<Claim> {
  for (const [featureId, feature] of Object.entries(features)) {
    const by = `"${resolveName(featureId, id)}"`;
    for (const [part, what] of PARTS) for (const name of namesIn(feature[part])) yield [`${what} "${name}"`, by];
    for (const { shortCode } of Object.values(feature.entities ?? {})) if (shortCode) yield [`Short code prefix "${shortCode}"`, by];
    for (const name of namesIn(feature.references?.types)) yield [`Reference type "${name}"`, by];
    for (const name of namesIn(feature.references?.categories)) yield [`Reference category "${name}"`, by];
    if (feature.designation) yield [`Designation "${feature.designation}"`, by];
    for (const type of feature.surface?.opens ?? []) yield [`Entity destination "${type}"`, by];
  }
  const pack = `"${id}"`;
  for (const language of namesIn(dsl)) yield [`Script language "${language}"`, pack];
  for (const { extensions } of Object.values(textEditor ?? {})) {
    for (const name of extensions ?? []) yield [`Text editor extension "${name}"`, pack];
  }
  for (const name of appExtensions ?? []) yield [`App extension "${name}"`, pack];
}

/** What the app keeps for itself in the database that it shares with the packs */
const OF_THE_APP: readonly Claim[] = HOST_ENTITY_TYPES.map((type) => [`Entity type "${type}"`, 'apack']);

/**
 * Which of `packs` can't be on together with those before it, by id, each with a name of it that is taken and by whom. One
 * that is switched off claims nothing
 */
export function claimProblems(packs: Iterable<CatalogPack>): ReadonlyMap<string, string> {
  const owners = new Map<string, string>(OF_THE_APP);
  const problems = new Map<string, string>();
  for (const { manifest, enabled } of packs) {
    if (!enabled) continue;
    const claims = [...claimsOf(manifest)];
    const taken = claims.find(([name]) => owners.has(name));
    if (taken) problems.set(manifest.id, `${taken[0]} is claimed by both ${owners.get(taken[0])} and ${taken[1]}`);
    else for (const [name, by] of claims) owners.set(name, by);
  }
  return problems;
}
