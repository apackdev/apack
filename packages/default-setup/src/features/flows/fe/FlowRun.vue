<template>
  <EmptyState
    v-if="tree.data === null"
    class="h-full"
    :icon="History"
    title="This run is no longer available"
    text="Runs are kept for 30 days."
  >
    <Button @click="emit('close')">All runs</Button>
  </EmptyState>
  <section v-else-if="tree.data" :aria-label="tree.data.label" class="flex h-full min-h-0 flex-col">
    <header class="flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
      <RunState :status="tree.data.status" :error="tree.data.error" />
      <h2 class="min-w-0 truncate text-base font-medium text-fg">{{ tree.data.label }}</h2>
      <span class="min-w-0 flex-1 truncate text-xs text-fg-subtle">
        {{ [startedOn, formatDateTime(tree.data.startedAt)].filter(Boolean).join(' · ') }}
      </span>
      <Button v-if="tree.data.status === 'active'" size="sm" :icon="Square" @click="stop({ run: id })">Stop</Button>
      <Button v-if="flowId" size="sm" :icon="FlowIcon" @click="emit('open-flow', flowId)">Open flow</Button>
    </header>
    <LoadState :of="tree" what="the run" />
    <div role="presentation" class="@container min-h-0 flex-1 overflow-y-auto" @keydown.esc="onEscape">
      <div class="flex min-h-full flex-col @3xl:h-full @3xl:flex-row">
        <div class="min-w-0 shrink-0 p-2 @3xl:w-80 @3xl:overflow-y-auto @3xl:border-r @3xl:border-line @4xl:w-96">
          <Tree
            ref="steps"
            :selection="chosen ? [chosen.id] : []"
            label="Steps"
            :nodes="nodes"
            :expanded="expanded"
            :press-expands="false"
            :row-height="28"
            @update:expanded="setExpanded"
            @update:selection="picked = $event[0]"
          >
            <template #icon="{ node: { data } }"><RunState :status="data.status" :error="data.error" /></template>
            <template #after="{ node: { data } }">
              <span v-if="data.completedAt" class="ml-auto shrink-0 pl-2 text-xs tabular-nums text-fg-subtle">
                {{ formatDuration(data.completedAt - data.startedAt) }}
              </span>
            </template>
          </Tree>
        </div>
        <div v-if="chosen" class="min-w-0 flex-1 border-t border-line p-4 @3xl:overflow-y-auto @3xl:border-t-0">
          <h3 class="mb-2 truncate font-medium text-fg">{{ chosen.label }}</h3>
          <RunResult :key="chosen.id" :run="chosen" />
        </div>
      </div>
    </div>
  </section>
  <LoadState v-else :of="tree" what="the run" />
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue';
import { focusUnlessCovered, usePlace } from '@apackdev/sdk/fe';
import type { RunTree } from '@apackdev/sdk/services';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import LoadState from '@apackdev/ui/design/LoadState';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { formatDateTime, formatDuration } from '@apackdev/ui/format';
import { History, Square } from 'lucide-vue-next';
import { useFeature } from '#generated/fe.ts';
import { startInWords } from '../model/catalog.ts';
import { FlowIcon } from './icons.ts';
import RunResult from './RunResult.vue';
import RunState from './RunState.vue';
import { useSeen } from './use-seen.ts';

/** One run, with every step it took and those of the flows it ran, as it goes on */
const props = defineProps<{ id: string }>();
const emit = defineEmits<{ 'close': []; 'open-flow': [id: string] }>();

const { view, run } = useFeature('flows');
const { stop } = run;
const tree = view.run(() => ({ id: props.id }));
const catalog = view.catalog();
useSeen(
  () => props.id,
  () => tree.data,
);
usePlace<{ runs: object }>().breadcrumbs(() => [{ label: 'Runs', to: { name: 'runs', params: {} } }, { label: tree.data?.label }]);

const flowId = computed(() => (tree.data?.kind === 'flow' ? tree.data.flowId : undefined));
const startedOn = computed(() => tree.data?.kind === 'flow' && catalog.data && startInWords(catalog.data, tree.data));

const nodeOf = (node: RunTree): TreeNode<RunTree> => ({
  id: node.id,
  name: node.label,
  data: node,
  ...(node.children.length > 0 && { children: node.children.map(nodeOf) }),
});
const nodes = computed(() => (tree.data ? [nodeOf(tree.data)] : []));

const rows = computed(() => {
  const read = (node: RunTree): RunTree[] => [node, ...node.children.flatMap(read)];
  return tree.data ? read(tree.data) : [];
});
/** Every step is shown as it comes, but for those in one that was closed */
const closed = ref<ReadonlySet<string>>(new Set());
const expanded = computed(() => rows.value.map(({ id }) => id).filter((id) => !closed.value.has(id)));
const setExpanded = (open: string[]) => {
  closed.value = new Set(rows.value.map(({ id }) => id).filter((id) => !open.includes(id)));
};

const picked = ref<string>();
/** The one that was picked, or else the step that failed, or the whole */
const chosen = computed(
  () =>
    rows.value.find(({ id }) => id === picked.value)
    ?? rows.value.findLast(({ kind, error }) => kind === 'step' && error !== undefined)
    ?? tree.data,
);

// The arrows go through the steps from the start
const steps = useTemplateRef('steps');
watch(steps, (drawn) => focusUnlessCovered(() => drawn?.focus()));

function onEscape(event: KeyboardEvent) {
  if (!event.defaultPrevented) emit('close');
}
</script>
