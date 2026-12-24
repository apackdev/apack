<template>
  <div role="group" :aria-label="pack.name">
    <div class="flex items-center gap-2 py-2 pl-2 pr-3">
      <RowButton class="flex-1" :aria-label="pack.name" :aria-describedby="`${id}-about`" :aria-expanded="isOpen" @click="isOpen = !isOpen">
        <template #icon>
          <ChevronRight
            :size="14"
            class="shrink-0 self-start text-fg-subtle transition-transform duration-fast"
            :class="['mt-1', isOpen && 'rotate-90']"
            aria-hidden="true"
          />
        </template>
        <span class="font-medium text-fg">{{ pack.name }}</span>
        <span v-if="pack.version" class="ml-2 text-xs text-fg-subtle">{{ pack.version }}</span>
        <span :id="`${id}-about`" class="block text-xs text-fg-subtle" :class="isOpen ? 'whitespace-normal' : 'truncate'">
          {{ pack.description || pack.id }}
        </span>
      </RowButton>
      <p v-if="doing" role="status" class="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted"><Spinner size="sm" />{{ doing }}…</p>
      <Button v-else-if="newer" size="sm" class="shrink-0" @click="update">Update to {{ newer }}</Button>
      <Switch :label="pack.name" hide-label :model-value="turning ?? pack.enabled" :disabled="!!doing" @update:model-value="turn" />
      <Menu align="end" :items="actions" :disabled="!!doing">
        <IconButton size="sm" :icon="Ellipsis" :label="`Actions for ${pack.name}`" />
      </Menu>
    </div>

    <div class="flex flex-col gap-1 pb-3 pl-9 pr-4 text-xs empty:hidden">
      <p v-if="problem" role="alert" class="break-words text-danger">{{ problem.title }}: {{ problem.text }}</p>
      <p v-if="pack.loadProblem" class="break-words text-danger">This pack isn’t running: {{ pack.loadProblem }}</p>
      <p v-for="missing in pack.dependencyProblems" :key="missing" class="break-words text-warning">{{ missing }}</p>
      <p v-if="pack.contentOffers.length && !isOpen" class="text-warning">
        The pack changed {{ formatCount(pack.contentOffers.length, 'item') }} that you also changed.
        <Button variant="link" tone="accent" @click="isOpen = true">Choose what to keep</Button>
      </p>
    </div>

    <PackDetails v-if="isOpen" :pack="pack" :attempt="attempt" class="pb-4 pl-9 pr-4" />
    <PackSourceDialog v-if="isReplacing" :replaces="pack" @close="isReplacing = false" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { ChevronRight, Ellipsis } from 'lucide-vue-next';
import type { AppPackSourceSummary, InstalledPackSummary } from '@apackdev/host/fe';
import { confirm } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import RowButton from '@apackdev/ui/design/RowButton';
import Spinner from '@apackdev/ui/design/Spinner';
import Switch from '@apackdev/ui/design/Switch';
import { formatCount } from '@apackdev/ui/format';
import { changePack, packChanges } from '@/runtime/pack-changes';
import { askPacks } from '@/transport/packs';
import { useAttempts } from './attempts';
import PackDetails from './PackDetails.vue';
import PackSourceDialog from './PackSourceDialog.vue';

/** An installed pack: what it is, what is wrong with it, and what can be done with it. It opens on everything about it */
const props = defineProps<{
  pack: InstalledPackSummary;
  /** The version of it that the app ships */
  shipped?: AppPackSourceSummary;
}>();

const id = useId();
const isOpen = ref(false);
const isReplacing = ref(false);
const { problem, attempt } = useAttempts();

const doing = computed(() => packChanges.get(props.pack.id));
/** The version it can be moved to: from the app for one that updates with it, and else from where it came */
const newer = computed(() => props.pack.appUpdate?.version ?? props.pack.availableVersion);

function update() {
  const { id: packId, name, appUpdate } = props.pack;
  return attempt(
    `Couldn’t update ${name}`,
    () =>
      appUpdate
        ? changePack(packId, 'Updating', 'updateFromApp', { packId, sourceRevision: appUpdate.sourceRevision })
        : changePack(packId, 'Updating', 'update', { packId }),
    `${name} was updated`,
  );
}

/** What it is being turned to, until the list says so */
const turning = ref<boolean>();
async function turn(isOn: boolean) {
  const { id: packId, name } = props.pack;
  turning.value = isOn;
  await attempt(`Couldn’t turn ${name} ${isOn ? 'on' : 'off'}`, () => askPacks('toggleEnabled', { packId }));
  turning.value = undefined;
}

const actions = (): MenuItem[] => [
  { label: 'Replace with your own…', run: () => (isReplacing.value = true) },
  ...(props.shipped ? [{ label: 'Restore the built-in version…', run: () => restore(props.shipped!) }] : []),
  { separator: true },
  { label: 'Remove…', danger: true, run: remove },
];

/** The one that was shown when it was asked for: the backend refuses another that took its place meanwhile */
async function restore({ version, sourceRevision }: AppPackSourceSummary) {
  const { id: packId, name } = props.pack;
  const isSure = await confirm({
    title: `Restore the built-in version of ${name}?`,
    text: `Version ${version} replaces the installed files, and the pack is turned on. The pack’s data and settings are kept.`,
    action: 'Restore',
  });
  if (!isSure) return;
  await attempt(
    `Couldn’t restore ${name}`,
    () => changePack(packId, 'Restoring', 'restore', { packId, sourceRevision }),
    `${name} was restored`,
  );
}

async function remove() {
  const { id: packId, name } = props.pack;
  const isSure = await confirm({
    title: `Remove ${name}?`,
    text: 'The pack’s files are deleted. Its data and settings are kept.',
    action: 'Remove',
    danger: true,
  });
  if (isSure) await attempt(`Couldn’t remove ${name}`, () => changePack(packId, 'Removing', 'uninstall', { packId }));
}
</script>
