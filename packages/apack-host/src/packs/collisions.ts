// What a registration may not take: a name the app or another registered pack declares, and an order another pack's
// projection reads. `staying` is the packs registered beside it, without the one it replaces.
import type { RowRules } from '@elmdb/ears';
import { _HOST_SERVICE_NAMES, type PackEARS, type PackRegistration } from '@apackdev/sdk/framework';
import { hasOwn } from '@apackdev/sdk/utils/pure';
import type { AdmittedPackContributions } from './contributions.ts';
import { appEARS } from './registered-ears.ts';

/**
 * The entries of `declared` (a pack's names of one kind) that use a name `reserved` owns, its key or its value: `"Memo"`, or
 * `"Run": "RunNode"` when they differ
 */
function reservedEntries(declared: Readonly<Record<string, string>>, reserved: Readonly<Record<string, string>>): string[] {
  const values = new Set(Object.values(reserved));
  return (
    Object.entries(declared)
      // An own key only: `constructor` or `toString` is a pack's to use
      .filter(([key, value]) => hasOwn(reserved, key) || values.has(value))
      .map(([key, value]) => (key === value ? `"${key}"` : `"${key}": "${value}"`))
  );
}

/** Throws when a pack's EARS entry uses a name (key or value) that the app or another registered pack declares */
export function checkEARS(registration: PackRegistration, staying: readonly PackRegistration[]): void {
  if (!registration.ears) return;
  const kinds = [
    ['entity type', (ears: PackEARS) => ears.entities],
    ['relation kind', (ears: PackEARS) => ears.relKinds],
    ['role', (ears: PackEARS) => ears.roles],
    ['rank index', (ears: PackEARS) => Object.fromEntries(Object.keys(ears.ranks ?? {}).map((name) => [name, name]))],
  ] as const;
  for (const [kind, namesOf] of kinds) {
    const declared = namesOf(registration.ears);
    const [reserved] = reservedEntries(declared, namesOf(appEARS()));
    if (reserved) throw new Error(`EARS collision: ${kind} ${reserved} — pack "${registration.id}" vs the app's own`);
    for (const existing of staying) {
      const [taken] = existing.ears ? reservedEntries(declared, namesOf(existing.ears)) : [];
      if (taken) throw new Error(`EARS collision: ${kind} ${taken} — pack "${registration.id}" vs "${existing.id}"`);
    }
  }
  // A short code names one entity type across the app, so two types may not number with one prefix
  const prefixes = (ears: PackEARS) =>
    Object.entries(ears.rowRules ?? {}).flatMap(([type, { shortCode }]) => (shortCode ? [[shortCode, type] as const] : []));
  const owners = new Map<string, string>();
  for (const existing of staying) {
    if (!existing.ears) continue;
    for (const [prefix, type] of prefixes(existing.ears)) owners.set(prefix, `${type} of pack "${existing.id}"`);
  }
  for (const [prefix, type] of prefixes(registration.ears)) {
    const owner = owners.get(prefix);
    if (owner) throw new Error(`EARS collision: short code prefix ${prefix} — ${type} of pack "${registration.id}" vs ${owner}`);
  }
}

/**
 * A projection reads what changed in each type it derives from, which the database keeps only for a type whose owner
 * declares `changeOrder`: one without it would derive everything again on every catch-up. The owner may be the pack
 * itself or a dependency. Another pack's projections are checked over the types this one declares, now or
 * in the version it replaces, so a new version that stops keeping an order another's projection reads is refused, and
 * nothing this pack doesn't declare can refuse it
 */
export function checkProjections(registration: PackRegistration, staying: readonly PackRegistration[], replaced?: PackRegistration): void {
  const ordered = new Map<string, RowRules>([...staying, registration].flatMap((reg) => Object.entries(reg.ears?.rowRules ?? {})));
  const declares = new Set([registration, replaced].flatMap((reg) => Object.keys(reg?.ears?.rowRules ?? {})));
  for (const reg of [registration, ...staying]) {
    for (const [featureId, feature] of Object.entries(reg.features ?? {})) {
      for (const [name, projection] of Object.entries(feature.projections ?? {})) {
        const unordered = projection.from.find(
          (type) => (reg === registration || declares.has(type)) && ordered.get(type)?.changeOrder !== true,
        );
        if (unordered === undefined) continue;
        const whose = reg === registration ? '' : `, which "${registration.id}" would stop keeping`;
        throw new Error(
          `Pack "${registration.id}" can't register: projection "${reg.id}/${featureId}/${name}" derives from `
            + `"${unordered}", which keeps no change order${whose}: give the entity \`changeOrder: true\` in the pack that declares it`,
        );
      }
    }
  }
}

/** The first of `keys` a registered pack already holds in what `held` reads off it, and that pack */
function firstTaken(
  keys: readonly string[],
  staying: readonly AdmittedPackContributions[],
  held: (pack: AdmittedPackContributions) => ReadonlyMap<string, unknown>,
): { key: string; holder: string } | undefined {
  for (const existing of staying) {
    const holds = held(existing);
    const key = keys.find((k) => holds.has(k));
    if (key) return { key, holder: existing.id };
  }
  return undefined;
}

/** Throws when the pack provides a service or a repository under a name the host or another pack provides one under */
export function checkProvided(registration: PackRegistration, staying: readonly AdmittedPackContributions[]): void {
  const providedServices = Object.keys(registration.services ?? {});
  // `repository` is what a user's scripts reach a pack's rows by, and the pack may gather it itself
  const hostService = providedServices.find((key) => key !== 'repository' && (_HOST_SERVICE_NAMES as readonly string[]).includes(key));
  if (hostService)
    throw new Error(`Service collision: key "${hostService}" — pack "${registration.id}" vs the host's own "${hostService}" service`);
  const service = firstTaken(providedServices, staying, (pack) => pack.services);
  if (service) throw new Error(`Service collision: key "${service.key}" — pack "${registration.id}" vs "${service.holder}"`);
  const repository = firstTaken(Object.keys(registration.repositories ?? {}), staying, (pack) => pack.repositories);
  if (repository) throw new Error(`Repository collision: "${repository.key}" — pack "${registration.id}" vs "${repository.holder}"`);
}
