<template>
  <div class="flex h-full flex-col bg-base">
    <div class="flex items-center gap-1 p-2">
      <SearchBox v-model="query" label="Search types, fields and links" placeholder="Search" size="sm" />
      <IconButton :icon="ListCollapse" label="Close all" size="sm" :disabled="open.length === 0" @click="open = []" />
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
      <Tree
        label="What the database holds"
        :nodes="nodes"
        :expanded="query.trim() ? nodes.map(({ id }) => id) : open"
        :selection="chosen"
        :query="query"
        @update:expanded="open = $event"
        @open="({ data }) => data && emit('choose', data)"
      >
        <template #after="{ node }">
          <span v-if="countOf(node) !== undefined" class="ml-auto shrink-0 text-xs tabular-nums text-fg-subtle">
            {{ formatCount(countOf(node)!) }}
          </span>
        </template>
        <template #empty><p class="px-2 py-4 text-center text-sm text-fg-subtle">Nothing matches “{{ query.trim() }}”</p></template>
      </Tree>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Box, Hash, ListCollapse, Network } from 'lucide-vue-next';
import type { CatalogItem, DataCatalog } from '@apackdev/host/fe';
import IconButton from '@apackdev/ui/design/IconButton';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { formatCount } from '@apackdev/ui/format';

const props = defineProps<{
  catalog: DataCatalog;
  /** The type whose rows are shown */
  type?: string;
}>();
const emit = defineEmits<{ choose: [item: CatalogItem] }>();

type Item = CatalogItem & { readonly count?: number };

const query = ref('');
const open = ref<string[]>(['type']);

const chosen = computed(() => (props.type === undefined ? [] : [`type:${props.type}`]));

const nodes = computed(() => {
  const { types, relations } = props.catalog;
  const fields = [...new Set(types.flatMap((type) => type.fields))].sort((a, b) => a.localeCompare(b));
  return [
    branch(
      'type',
      'Types',
      Box,
      types.map(({ name, rows }) => ({ kind: 'type', name, count: rows })),
    ),
    branch(
      'field',
      'Fields',
      Hash,
      fields.map((name) => ({ kind: 'field', name })),
    ),
    branch(
      'relation',
      'Links',
      Network,
      relations.map(({ kind, count }) => ({ kind: 'relation', name: kind, count })),
    ),
  ].filter(({ children }) => !query.value.trim() || children.length > 0);
});

/** One of the three lists, with what the search finds of it */
function branch(id: CatalogItem['kind'], name: string, icon: TreeNode['icon'], items: Item[]) {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean);
  const found = items.filter((item) => words.every((word) => item.name.toLowerCase().includes(word)));
  const children = found.map((item): TreeNode<Item | undefined> => ({ id: `${id}:${item.name}`, name: item.name, icon, data: item }));
  return { id, name, children, data: undefined } satisfies TreeNode<Item | undefined>;
}

const countOf = (node: TreeNode<Item | undefined>) => (node.data ? node.data.count : node.children?.length);
</script>
