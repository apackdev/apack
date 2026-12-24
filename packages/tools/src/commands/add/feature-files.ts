// Writing a feature: its files, and its line in `pack.ts`. `apack pack add feature` adds one to a pack, and `apack pack init`
// writes the first.
import { Script } from 'node:vm';
import { PACK_FILE } from '@apackdev/host/pack-format';
import { renderTemplate } from '../../templates.ts';
import { openDefinition, quoted } from './definition.ts';
import { toLabel, writeNew } from './write.ts';

export interface NewFeature {
  readonly id: string;
  readonly description: string;
  readonly label?: string;
  readonly icon?: string;
  readonly designation?: string;
  readonly systemOnly?: boolean;
}

/** The type of what a scaffolded feature stores */
export const entityOf = (feature: string): string => `${feature[0]!.toUpperCase()}${feature.slice(1)}Item`;

/** Whether a constant can be called `name`, as each feature is: `export` or `new` can't */
export function isFreeName(name: string): boolean {
  try {
    // Only compiled. A module's own word is none to a script
    new Script(`'use strict'; const ${name} = 0;`);
    return name !== 'await';
  } catch {
    return false;
  }
}

/** Writes a feature's files and lists it in `pack.ts`. Answers the files that are new */
export function writeFeature(root: string, { id, description, label, icon, designation, systemOnly }: NewFeature): string[] {
  const folder = `src/features/${id}`;
  const pack = openDefinition(root, PACK_FILE);
  pack.add(['features'], id);
  pack.import(id, `${folder}/feature.ts`);

  const DESCRIPTION = quoted(description);
  const ENTITY = entityOf(id);
  const created = writeNew(
    root,
    systemOnly
      ? {
          [`${folder}/feature.ts`]: renderTemplate('pack/src/features/system-only/feature.ts', { FEATURE: id, DESCRIPTION }),
          [`${folder}/be/contract.ts`]: renderTemplate('pack/src/features/system-only/be/contract.ts'),
          [`${folder}/be/system.ts`]: renderTemplate('pack/src/features/system-only/be/system.ts', { FEATURE: id }),
          [`tests/features/${id}.spec.ts`]: renderTemplate('pack/tests/features/system-only.spec.ts', { FEATURE: id }),
        }
      : {
          [`${folder}/feature.ts`]: renderTemplate('pack/src/features/feature/feature.ts', {
            FEATURE: id,
            ENTITY,
            DESCRIPTION,
            LABEL: quoted(label ?? toLabel(id)),
            ICON: quoted(icon ?? 'Box'),
          }),
          [`${folder}/entities.ts`]: renderTemplate('pack/src/features/feature/entities.ts', { ENTITY }),
          [`${folder}/page.vue`]: renderTemplate('pack/src/features/feature/page.vue', { FEATURE: id }),
          [`tests/features/${id}.spec.ts`]: renderTemplate('pack/tests/features/feature.spec.ts', { FEATURE: id }),
        },
  );
  if (designation !== undefined && created.includes(`${folder}/feature.ts`)) {
    const feature = openDefinition(root, `${folder}/feature.ts`);
    feature.add([], 'designation', quoted(designation));
    feature.save();
  }
  pack.save();
  return created;
}
