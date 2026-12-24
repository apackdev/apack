<template>
  <SettingsPage v-bind="$props">
    <template #actions>
      <p role="status" class="mr-2 text-xs text-fg-muted">{{ checked }}</p>
      <Button v-if="packs.length" variant="ghost" :loading="isChecking" @click="checkForUpdates">Check for updates</Button>
      <Button :icon="Plus" @click="asked = {}">Install…</Button>
    </template>

    <p v-if="problem" role="alert" class="break-words text-xs text-danger">{{ problem.title }}: {{ problem.text }}</p>
    <p v-if="list.error" role="alert" class="break-words text-sm text-danger">Couldn’t load packs: {{ list.error }}</p>
    <p v-else-if="!list.data" role="status" class="text-sm text-fg-muted">Loading packs…</p>

    <Section v-if="packs.length || coming.length" frame="lined">
      <p v-for="[pack, doing] in coming" :key="pack" role="status" class="flex items-center gap-2 px-4 py-3 text-sm text-fg-muted">
        <Spinner size="sm" />{{ doing }} {{ pack }}…
      </p>
      <PackRow v-for="pack in packs" :key="pack.id" :pack="pack" :shipped="shipped.find(({ id }) => id === pack.id)" />
    </Section>
    <EmptyState
      v-else-if="list.data"
      :icon="Blocks"
      title="No packs installed"
      text="Packs add features to apack. Install one from GitHub, a URL or a folder."
    />

    <Section
      v-if="missing.length"
      title="Not installed"
      help="These packs come with apack. You can install them at any time."
      frame="lined"
    >
      <div v-for="source in missing" :key="source.id" role="group" :aria-label="source.name" class="flex items-center gap-2 py-2 pl-4 pr-3">
        <p class="min-w-0 flex-1 truncate text-sm font-medium text-fg">
          {{ source.name }}<span class="ml-2 text-xs font-normal text-fg-subtle">{{ source.version }}</span>
        </p>
        <Button size="sm" :loading="packChanges.has(source.id)" @click="putBack(source)">Install</Button>
        <Menu align="end" :items="[{ label: 'Replace with your own…', run: () => (asked = { replaces: source }) }]">
          <IconButton size="sm" :icon="Ellipsis" :label="`Actions for ${source.name}`" />
        </Menu>
      </div>
    </Section>
    <ul v-if="sourceProblems.length" class="flex flex-col gap-1 text-xs text-warning">
      <li v-for="{ id, message } in sourceProblems" :key="`${id} ${message}`" class="break-words">
        The version of {{ id }} that comes with apack can’t be used: {{ message }}
      </li>
    </ul>

    <PackSourceDialog v-if="asked" v-bind="asked" @close="asked = undefined" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import { Blocks, Ellipsis, Plus } from 'lucide-vue-next';
import { HOST, type AppPackSourceSummary, type PackListView } from '@apackdev/host/fe';
import { untypedUseView } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu from '@apackdev/ui/design/Menu';
import Section from '@apackdev/ui/design/Section';
import Spinner from '@apackdev/ui/design/Spinner';
import { formatCount } from '@apackdev/ui/format';
import { changePack, packChanges } from '@/runtime/pack-changes';
import { askPacks } from '@/transport/packs';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import { useAttempts } from './attempts';
import PackRow from './PackRow.vue';
import PackSourceDialog from './PackSourceDialog.vue';

defineProps<PageHeading>();

const list = untypedUseView<PackListView>(HOST.packs, 'list');
const packs = computed(() => list.data?.packs ?? []);
const shipped = computed(() => list.data?.appPackSources ?? []);
const sourceProblems = computed(() => list.data?.appPackSourceProblems ?? []);
const missing = computed(() => shipped.value.filter((source) => !packs.value.some(({ id }) => id === source.id)));
/** Those on their way that no row is about yet */
const coming = computed(() => {
  const ids = new Set([...packs.value, ...missing.value].map(({ id }) => id));
  return [...packChanges].filter(([pack]) => !ids.has(pack));
});

/** What the dialog asks a source for, while it is open */
const asked = shallowRef<{ replaces?: { id: string; name: string } }>();
const { problem, attempt } = useAttempts();

const putBack = ({ id: packId, name, sourceRevision }: AppPackSourceSummary) =>
  attempt(
    `Couldn’t install ${name}`,
    () => changePack(packId, 'Installing', 'restore', { packId, sourceRevision }),
    `${name} was installed`,
  );

const isChecking = ref(false);
const hasChecked = ref(false);
async function checkForUpdates() {
  hasChecked.value = false;
  isChecking.value = true;
  hasChecked.value = await attempt('Couldn’t check for updates', () => askPacks('checkForUpdates', {}));
  isChecking.value = false;
}
/** What the check found, as the list says it from then on */
const checked = computed(() => {
  if (!hasChecked.value) return '';
  const updates = packs.value.filter(({ appUpdate, availableVersion }) => appUpdate || availableVersion).length;
  if (updates > 0) return `${formatCount(updates, 'update')} available`;
  return packs.value.some(({ updateCheckError }) => updateCheckError) ? 'Couldn’t check every pack' : 'All packs are up to date';
});
</script>
