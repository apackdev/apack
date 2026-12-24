<template>
  <div ref="root" class="flex min-w-0 flex-col gap-4 text-xs">
    <section v-if="pack.contentOffers.length" :aria-labelledby="`${id}-decisions`" class="flex flex-col gap-2">
      <h4 :id="`${id}-decisions`" class="font-medium text-fg-muted">Changed by you and the pack</h4>
      <div
        v-for="offer in pack.contentOffers"
        :key="offer.key"
        role="group"
        :aria-label="offer.label"
        class="rounded-md border border-line p-3"
      >
        <p class="break-words text-sm font-medium text-fg">{{ offer.label }}</p>
        <p class="mt-0.5 max-w-prose text-fg-muted">
          You changed {{ offer.parts.length ? listed(offer.parts) : 'this item' }}.
          {{
            offer.kind === 'update'
              ? `${pack.name}${pack.version ? ` ${pack.version}` : ''} comes with a different version. Using it replaces the whole item, including your changes.`
              : `${pack.name} no longer includes this item.`
          }}
        </p>
        <div class="mt-2 flex flex-wrap items-center gap-1">
          <Button v-if="offer.kind === 'update'" size="sm" :disabled="isDeciding" @click="take(offer)">Use the pack’s version</Button>
          <Button size="sm" :disabled="isDeciding" @click="keep(offer)">Keep mine</Button>
          <Button v-if="offer.kind === 'removed'" size="sm" variant="ghost" tone="danger" :disabled="isDeciding" @click="discard(offer)">
            Delete
          </Button>
        </div>
      </div>
    </section>

    <section v-if="pack.contentKept.length" :aria-labelledby="`${id}-kept`" class="flex flex-col gap-2">
      <h4 :id="`${id}-kept`" class="font-medium text-fg-muted">Kept with your changes</h4>
      <ul class="divide-y divide-line rounded-md border border-line">
        <li v-for="kept in pack.contentKept" :key="kept.key" class="flex min-w-0 items-center gap-2 py-1 pl-3 pr-1">
          <span class="min-w-0 flex-1 truncate text-sm text-fg" :title="kept.label">{{ kept.label }}</span>
          <Button
            size="sm"
            variant="ghost"
            :aria-label="`Use the pack’s version of ${kept.label}`"
            :disabled="isDeciding"
            @click="take(kept)"
          >
            Use the pack’s version
          </Button>
        </li>
      </ul>
    </section>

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
        <ul v-if="pack.features.length" class="flex flex-col gap-2">
          <li v-for="feature in pack.features" :key="feature.id">
            <p class="flex items-center gap-2 text-sm text-fg">
              {{ feature.surface?.label ?? feature.id }}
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
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
import type { InstalledPackSummary } from '@apackdev/host/fe';
import { hasDesignation } from '@apackdev/sdk/fe';
import { inWords } from '@apackdev/sdk/utils/pure';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import Disclosure from '@apackdev/ui/design/Disclosure';
import { formatCount, formatDate } from '@apackdev/ui/format';
import { askPacks } from '@/transport/packs';
import type { useAttempts } from './attempts';
import DeletedPages from './DeletedPages.vue';

/** Everything about an installed pack: what the user has to decide about its content, where it is from, and what it brings */
const props = defineProps<{
  pack: InstalledPackSummary;
  /** Tries something, and says why when it can't be done */
  attempt: ReturnType<typeof useAttempts>['attempt'];
}>();
type Item = { key: string; label: string };
type Feature = InstalledPackSummary['features'][number];

const id = useId();
const listed = (names: readonly string[]) => new Intl.ListFormat('en').format(names);

const isDeciding = ref(false);
async function decide(what: string, { key, label }: Item, name: 'restoreContentItem' | 'dismissContentOffer' | 'deleteContentItem') {
  isDeciding.value = true;
  await props.attempt(`Couldn’t ${what} ${label}`, () => askPacks(name, { packId: props.pack.id, key }));
  isDeciding.value = false;
}
const take = (item: Item) => decide('use the pack’s version of', item, 'restoreContentItem');
const keep = (item: Item) => decide('keep your version of', item, 'dismissContentOffer');
const discard = (item: Item) => decide('delete', item, 'deleteContentItem');

// What was decided goes, and the button that was pressed with it: the first that is left takes the focus
const root = useTemplateRef<HTMLElement>('root');
watch(
  () => [props.pack.contentOffers, props.pack.contentKept],
  async () => {
    if (!root.value?.contains(document.activeElement)) return;
    await nextTick();
    if (document.activeElement === document.body) root.value?.querySelector<HTMLElement>('button:enabled')?.focus();
  },
);

const facts = computed(() => {
  const { pack } = props;
  const all: { name: string; value?: string | false; isProblem?: boolean }[] = [
    { name: 'ID', value: pack.id },
    { name: 'Manifest', value: !pack.version && 'Couldn’t be read', isProblem: true },
    { name: 'Updates', value: pack.updatesWith === 'app' ? 'With apack' : pack.installedFrom ? `From ${pack.installedFrom}` : 'Manually' },
    { name: 'Update check', value: pack.updateCheckError, isProblem: true },
    { name: 'Built-in version', value: pack.appSourceProblem, isProblem: true },
    { name: 'Requires', value: pack.hostVersion && `apack ${pack.hostVersion}` },
    { name: 'Permissions', value: listed(pack.permissions), isProblem: true },
    { name: 'Installed', value: pack.installedAt && formatDate(pack.installedAt) },
    { name: 'Folder', value: pack.dir },
  ];
  return all.filter(({ value }) => value);
});

/** What of a pack is no feature's: its services beside those of its features, and all of them where it names no features */
const contents = computed(() => {
  const { features, services, systems, lifecycleHooks, entities, relKinds, roles, steps, artifacts, blocks } = props.pack;
  const ofFeatures = new Set(features.flatMap((feature) => feature.services));
  return [
    { kind: 'system', names: features.length ? [] : systems },
    { kind: 'service', names: services.filter((service) => !ofFeatures.has(service)) },
    { kind: 'boot hook', names: lifecycleHooks },
    { kind: 'entity type', names: Object.keys(entities) },
    { kind: 'relation kind', names: Object.values(relKinds) },
    { kind: 'role', names: Object.values(roles) },
    { kind: 'step', names: steps },
    { kind: 'artifact', names: artifacts },
    { kind: 'block', names: blocks },
  ].filter(({ names }) => names.length > 0);
});

const summary = computed(() => {
  const { features, migrationCount } = props.pack;
  const counts = [
    { kind: 'feature', count: features.length },
    ...contents.value.map(({ kind, names }) => ({ kind, count: names.length })),
    { kind: 'migration', count: migrationCount },
  ];
  return counts
    .filter(({ count }) => count > 0)
    .map(({ kind, count }) => formatCount(count, kind))
    .join(', ');
});

const partsOf = ({ hasSystem, surface, references, services }: Feature) =>
  [
    hasSystem && 'system',
    surface && 'view',
    references && Object.keys(references.types).length > 0 && `references: ${Object.keys(references.types).join(', ')}`,
    services.length > 0 && `services: ${services.join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
</script>
