<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
      <Segmented
        :model-value="section"
        label="What to list"
        hide-label
        size="sm"
        :options="SECTIONS"
        @update:model-value="emit('section', $event)"
      />
      <template v-if="section === 'flows'">
        <SearchBox v-model="query" label="Search flows" size="sm" class="min-w-0 max-w-56 flex-1" />
        <div class="ml-auto flex shrink-0 items-center gap-1">
          <Button size="sm" variant="solid" tone="accent" :icon="Plus" @click="make">New flow</Button>
          <Menu :items="moreItems" align="end"><IconButton :icon="Ellipsis" label="Pause, import and export" size="sm" /></Menu>
        </div>
      </template>
    </header>
    <PausedBar />
    <FlowList
      v-if="all.data"
      v-show="section === 'flows'"
      :flows="all.data"
      :query="query"
      @open="emit('open', $event)"
      @added="emit('added', $event)"
      @clear="query = ''"
    />
    <LoadState v-else-if="section === 'flows'" class="flex-1" :of="all" what="the flows" />
    <slot v-if="section === 'runs'" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { usePageCommands } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Segmented from '@apackdev/ui/design/Segmented';
import { Download, Ellipsis, Pause, Play, Plus, Upload } from 'lucide-vue-next';
import { useFeature, useSettings } from '#generated/fe.ts';
import FlowList from './FlowList.vue';
import PausedBar from './PausedBar.vue';
import { useFlowActions } from './use-flow-actions.ts';

type Section = 'flows' | 'runs';

/** The flows there are, or what they did */
defineProps<{ section: Section }>();
const emit = defineEmits<{ section: [section: Section]; open: [id: string]; added: [id: string] }>();
defineSlots<{ /** What the flows did */ default?(): unknown }>();

const SECTIONS = [
  { value: 'flows', label: 'Flows' },
  { value: 'runs', label: 'Runs' },
] as const;

const { view, settings } = useFeature('flows');
const all = view.all();
const { set } = useSettings('flows');
const { add, importFiles, exportThese } = useFlowActions();

const query = ref('');

async function make() {
  const id = await add();
  if (id !== undefined) emit('added', id);
}

const pauseOrResume = () => void set({ path: ['isPaused'], value: !settings.isPaused });
const exportAll = () => void exportThese((all.data ?? []).map(({ id }) => id));

const moreItems = (): MenuItem[] => [
  settings.isPaused
    ? { label: 'Resume all flows', icon: Play, run: pauseOrResume }
    : { label: 'Pause all flows', icon: Pause, run: pauseOrResume },
  { separator: true },
  { label: 'Import…', icon: Upload, run: () => void importFiles() },
  { label: 'Export all…', icon: Download, run: exportAll },
];
// It is there while a flow is open too, so another can be made then
usePageCommands({ 'new-flow': () => void make(), 'pause': pauseOrResume, 'import': () => void importFiles(), 'export': exportAll });
</script>
