<template>
  <div class="@container min-h-0 flex-1 overflow-y-auto p-2">
    <Tree
      v-if="flows"
      v-model:selection="selection"
      v-model:renaming="renaming"
      label="Flows"
      :nodes="nodes"
      multiple
      renamable
      :validate-name="(_node, name) => (name.trim() ? undefined : 'Give it a name')"
      :menu="menuOf"
      :query="query"
      :row-height="34"
      @open="({ id }) => emit('open', id)"
      @rename="({ id }, name) => rename(id, name)"
      @remove="(removed) => remove(removed.map(({ data }) => data))"
    >
      <template #name="{ node: { name, data } }">
        <Highlight :text="name" :query="query" class="min-w-0 shrink-0 truncate text-fg" />
        <span v-if="data.description" class="hidden min-w-0 flex-1 truncate text-xs text-fg-subtle @lg:inline">{{ data.description }}</span>
      </template>
      <template #after="{ node: { data } }">
        <span class="ml-auto flex shrink-0 items-center gap-3 pl-2 text-xs text-fg-subtle">
          <Tooltip v-if="data.problems.length > 0" :text="data.problems.join('. ')">
            <span role="img" aria-label="It can't work yet"><TriangleAlert :size="14" class="text-warning" aria-hidden="true" /></span>
          </Tooltip>
          <!-- Each as wide in every row, so that they are read down as columns -->
          <span class="hidden w-48 truncate @2xl:inline">{{ data.starts.join(', ') || 'Nothing starts it' }}</span>
          <span class="flex w-3.5 items-center gap-1.5 @md:w-20">
            <template v-if="last.data?.[data.id]">
              <RunState :status="last.data[data.id].status" :error="last.data[data.id].error" />
              <span class="hidden @md:inline">{{ formatRelativeTime(last.data[data.id].startedAt, now) }}</span>
            </template>
          </span>
          <span class="hidden w-14 justify-end @md:flex"><OriginBadge :origin="data.origin" /></span>
          <Switch
            :model-value="data.enabled"
            :label="`${data.label} starts by itself`"
            hide-label
            @update:model-value="setEnabled([data.id], $event)"
          />
        </span>
      </template>
      <template #empty>
        <EmptyState v-if="query" :icon="FlowIcon" :title="`Nothing matches “${query}”`">
          <Button @click="emit('clear')">Clear search</Button>
        </EmptyState>
        <EmptyState v-else :icon="FlowIcon" title="There are no flows yet" text="A flow is steps the app takes when something happens.">
          <Button variant="solid" tone="accent" :icon="Plus" @click="make">New flow</Button>
        </EmptyState>
      </template>
    </Tree>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useNow } from '@apackdev/ui/composables/useNow';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import Switch from '@apackdev/ui/design/Switch';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { formatRelativeTime } from '@apackdev/ui/format';
import { Copy, Download, Pencil, Plus, Power, PowerOff, TriangleAlert } from 'lucide-vue-next';
import { removalItem } from '#features/scripts/shared/ask-to-remove.ts';
import OriginBadge from '#features/scripts/shared/OriginBadge.vue';
import { useFeature } from '#features/scripts/window.ts';
import type { FlowSummary } from '../views.ts';
import { FlowIcon } from './icons.ts';
import RunState from './RunState.vue';
import { useFlowActions } from './use-flow-actions.ts';

/** Every flow, with what starts it, whether it does, and how it last went */
const props = defineProps<{ flows: readonly FlowSummary[] | undefined; query: string }>();
const emit = defineEmits<{ open: [id: string]; added: [id: string]; clear: [] }>();

const { view } = useFeature('flows');
const { add, duplicate, rename, setEnabled, exportThese, remove } = useFlowActions();

const last = view.lastRuns(() => ({ flows: (props.flows ?? []).map(({ id }) => id) }), { keepPrevious: true });
const now = useNow();

const nodes = computed((): TreeNode<FlowSummary>[] => {
  const words = props.query.toLowerCase().split(/\s+/).filter(Boolean);
  return (props.flows ?? [])
    .filter(({ label, description = '', starts, id }) => {
      const text = `${label} ${description} ${starts.join(' ')} ${id}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .map((flow) => ({ id: flow.id, name: flow.label, icon: FlowIcon, data: flow }));
});

const selection = ref<string[]>([]);
const renaming = ref<string | null>(null);

async function make() {
  const id = await add();
  if (id !== undefined) emit('added', id);
}

function menuOf(node: TreeNode<FlowSummary> | undefined): MenuItem[] {
  if (!node) return [{ label: 'New flow', icon: Plus, run: () => void make() }];
  // What is asked for on a row is about all that is selected when the row is part of that
  const meant = selection.value.includes(node.id)
    ? nodes.value.filter(({ id }) => selection.value.includes(id)).map(({ data }) => data)
    : [node.data];
  const removal = removalItem(meant, () => void remove(meant));
  const off = meant.filter(({ enabled }) => !enabled).map(({ id }) => id);
  const on = meant.filter(({ enabled }) => enabled).map(({ id }) => id);
  return [
    ...(off.length > 0 ? [{ label: 'Turn on', icon: Power, run: () => void setEnabled(off, true) }] : []),
    ...(on.length > 0 ? [{ label: 'Turn off', icon: PowerOff, run: () => void setEnabled(on, false) }] : []),
    { separator: true },
    ...(meant.length === 1
      ? [
          { label: 'Rename', icon: Pencil, shortcut: 'f2', run: () => (renaming.value = node.id) } as const,
          { label: 'Duplicate', icon: Copy, run: () => void copy(node.id) },
        ]
      : []),
    { label: 'Export…', icon: Download, run: () => void exportThese(meant.map(({ id }) => id)) },
    ...(removal ? [{ separator: true } as const, removal] : []),
  ];
}

async function copy(id: string) {
  const copied = await duplicate(id);
  if (copied !== undefined) emit('added', copied);
}
</script>
