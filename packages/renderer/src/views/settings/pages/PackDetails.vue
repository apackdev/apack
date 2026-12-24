<template>
  <div class="flex min-w-0 flex-col gap-4 text-xs">
    <DeletedPages v-if="pack.enabled && hasDesignation('pages')" :pack="pack" :attempt="attempt" />

    <dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1">
      <template v-for="{ name, value, isProblem } in facts" :key="name">
        <dt class="text-fg-subtle">{{ name }}</dt>
        <dd class="break-words" :class="isProblem ? 'text-warning' : 'text-fg-muted'">{{ value }}</dd>
      </template>
    </dl>

    <Disclosure heading label="Contents" class="-ml-1.5">
      <template #about><span class="truncate">{{ summary }}</span></template>
      <div class="mt-1 flex flex-col gap-3 pl-1.5">
        <ul v-if="features.length" class="flex flex-col gap-2">
          <li v-for="[featureId, feature] in features" :key="featureId">
            <p class="flex items-center gap-2 text-sm text-fg">
              {{ feature.surface?.label ?? featureId }}
              <Badge v-if="feature.designation">{{ feature.designation }}</Badge>
            </p>
            <p class="max-w-prose text-fg-muted">{{ feature.description }}</p>
            <p v-if="partsOf(feature)" class="text-fg-subtle">{{ partsOf(feature) }}</p>
          </li>
        </ul>
        <dl class="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1">
          <template v-for="{ kind, names } in contents" :key="kind">
            <dt class="text-fg-subtle">{{ inWords(`${kind}s`) }}</dt>
            <dd class="break-words font-mono text-fg-muted">{{ names.join(', ') }}</dd>
          </template>
        </dl>
      </div>
    </Disclosure>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { InstalledPackSummary } from '@apackdev/host/fe';
import type { FeatureManifest } from '@apackdev/sdk/framework';
import { hasDesignation } from '@apackdev/sdk/fe';
import { inWords } from '@apackdev/sdk/utils/pure';
import Badge from '@apackdev/ui/design/Badge';
import Disclosure from '@apackdev/ui/design/Disclosure';
import { formatCount, formatDate } from '@apackdev/ui/format';
import type { useAttempts } from './attempts.ts';
import DeletedPages from './DeletedPages.vue';

/** Everything about an installed pack: its pages that were deleted, where it is from, and what it brings */
const props = defineProps<{
  pack: InstalledPackSummary;
  /** Tries something, and says why when it can't be done */
  attempt: ReturnType<typeof useAttempts>['attempt'];
}>();

const facts = computed(() => {
  const { pack } = props;
  const all: { name: string; value?: string | false; isProblem?: boolean }[] = [
    { name: 'ID', value: pack.id },
    { name: 'Manifest', value: !pack.manifest && "Couldn't be read", isProblem: true },
    { name: 'Updates', value: pack.updatesWith === 'app' ? 'With apack' : pack.installedFrom ? `From ${pack.installedFrom}` : 'Manually' },
    { name: 'Update check', value: pack.updateCheckError, isProblem: true },
    { name: 'Built-in version', value: pack.appSourceProblem, isProblem: true },
    { name: 'Requires', value: pack.manifest?.hostVersion && `apack ${pack.manifest.hostVersion}` },
    { name: 'Installed', value: pack.installedAt && formatDate(pack.installedAt) },
    { name: 'Folder', value: pack.dir },
  ];
  return all.filter(({ value }) => value);
});

const features = computed(() => Object.entries(props.pack.manifest?.features ?? {}));

/** The types the pack's features declare, which rows, flows and threads are made of */
const contents = computed(() => {
  const all = features.value.map(([, feature]) => feature);
  const named = (part: 'entities' | 'steps' | 'artifacts' | 'blocks') => all.flatMap((feature) => Object.keys(feature[part] ?? {}));
  return [
    { kind: 'entity type', names: named('entities') },
    { kind: 'relation kind', names: all.flatMap(({ relations = {} }) => Object.keys(relations)) },
    { kind: 'role', names: all.flatMap(({ roles = [] }) => roles) },
    { kind: 'step', names: named('steps') },
    { kind: 'artifact', names: named('artifacts') },
    { kind: 'block', names: named('blocks') },
  ].filter(({ names }) => names.length > 0);
});

const summary = computed(() => {
  const { app = {}, pack = {} } = props.pack.manifest?.migrations ?? {};
  const counts = [
    { kind: 'feature', count: features.value.length },
    ...contents.value.map(({ kind, names }) => ({ kind, count: names.length })),
    { kind: 'migration', count: Object.keys(app).length + Object.keys(pack).length },
  ];
  return counts
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) => formatCount(count, kind))
    .join(', ');
});

const partsOf = ({ system, surface, references, services }: FeatureManifest) =>
  [
    system && 'system',
    surface && 'view',
    references && `references: ${Object.keys(references.types).join(', ')}`,
    services && `services: ${services.join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
</script>
