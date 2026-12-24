<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
      <SearchBox v-model="query" label="Search scripts" size="sm" class="min-w-0 max-w-56 flex-1" />
      <Segmented v-model="kind" label="Show" hide-label size="sm" :options="KINDS" />
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <Menu :items="newItems" align="end"><Button size="sm" variant="solid" tone="accent" :icon="Plus">New</Button></Menu>
        <Menu :items="moreItems" align="end"><IconButton :icon="Ellipsis" label="Import and export" size="sm" /></Menu>
      </div>
    </header>

    <LoadState :of="all" what="the scripts" />
    <div v-if="all.data" class="@container min-h-0 flex-1 overflow-y-auto p-2">
      <Tree
        v-model:selection="selection"
        v-model:renaming="renaming"
        :expanded="expanded"
        label="Scripts"
        :nodes="nodes"
        multiple
        :renamable="({ data }) => data.script !== undefined || !isBuiltIn(data.category)"
        :validate-name="(_node, name) => (name.trim() ? undefined : 'Enter a name')"
        :menu="menuOf"
        :query="query"
        :row-height="30"
        @update:expanded="setExpanded"
        @open="({ data }) => data.script && emit('open', data.script.id)"
        @rename="rename"
        @remove="(removed) => remove(scriptsIn(removed))"
      >
        <template #icon="{ node: { data } }">
          <CategoryDot v-if="!data.script" :tag="tagOf(data.category, settings.categoryColors)" />
          <component :is="KIND_ICONS[data.script.kind]" v-else :size="14" class="shrink-0 text-fg-subtle" aria-hidden="true" />
        </template>
        <template #name="{ node }">
          <Highlight
            :text="node.name"
            :query="query"
            class="min-w-0 shrink-0 truncate"
            :class="!node.data.script && 'font-medium text-fg'"
          />
          <span v-if="node.data.script?.description" class="hidden min-w-0 flex-1 truncate text-xs text-fg-subtle @md:inline">
            {{ node.data.script.description }}
          </span>
        </template>
        <template #after="{ node }">
          <span v-if="!node.data.script" class="ml-1 text-xs text-fg-subtle">{{ node.children?.length }}</span>
          <span v-else class="ml-auto flex shrink-0"><OriginBadge :origin="node.data.script.origin" /></span>
        </template>
        <template #empty>
          <EmptyState :icon="SquareFunction" :title="query ? `Nothing matches “${query}”` : 'No scripts yet'">
            <Button v-if="query" @click="query = ''">Clear search</Button>
          </EmptyState>
        </template>
      </Tree>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, h, ref, type FunctionalComponent } from 'vue';
import { Copy, Download, Ellipsis, Palette, Pencil, Plus, SquareFunction, Upload } from 'lucide-vue-next';
import { notify, usePageCommands, type ViewState } from '@apackdev/sdk/fe';
import type { TagNumber } from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Highlight from '@apackdev/ui/design/Highlight';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Segmented from '@apackdev/ui/design/Segmented';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { TAG_NAMES, tagOf } from '../model/categories.ts';
import { hasWords } from '../model/search.ts';
import { askToRemove, removalItem } from '../shared/ask-to-remove.ts';
import { exportChosen, importChosen } from '../shared/choose-files.ts';
import OriginBadge from '../shared/OriginBadge.vue';
import type { ScriptSummary } from '../views.ts';
import { useFeature, useSettings } from '#generated/fe.ts';
import CategoryDot from './CategoryDot.vue';
import { FIRST_LINES, KIND_ICONS } from './kinds.ts';

const props = defineProps<{ all: ViewState<readonly ScriptSummary[]> }>();
const emit = defineEmits<{ open: [id: string]; added: [id: string] }>();

const scripts = computed(() => props.all.data ?? []);
const { run, settings } = useFeature('scripts');
const colors = useSettings('scripts');

const KINDS = [
  { value: 'all', label: 'All' },
  { value: 'action', label: 'Actions' },
  { value: 'prompt', label: 'Prompts' },
] as const;

const query = ref('');
const kind = ref<(typeof KINDS)[number]['value']>('all');

/** A row: a script, or the category that others are under */
interface Row {
  category: string;
  script?: ScriptSummary;
}

const shown = computed(() =>
  scripts.value.filter(
    (script) =>
      (kind.value === 'all' || script.kind === kind.value)
      && hasWords(query.value, script.label, script.description, script.category, script.id),
  ),
);

const idOf = (category: string) => `category ${category}`;
const nodes = computed((): TreeNode<Row>[] =>
  [...Map.groupBy(shown.value, ({ category }) => category)]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([category, scripts]) => ({
      id: idOf(category),
      name: category,
      data: { category },
      children: scripts.map((script) => ({ id: script.id, name: script.label, data: { category, script } })),
    })),
);

/** The categories that were closed. A search opens what it finds something in */
const closed = ref<ReadonlySet<string>>(new Set());
const expanded = computed(() => nodes.value.map(({ id }) => id).filter((id) => query.value !== '' || !closed.value.has(id)));
function setExpanded(open: string[]) {
  if (query.value === '') closed.value = new Set(nodes.value.map(({ id }) => id).filter((id) => !open.includes(id)));
}

const selection = ref<string[]>([]);
const renaming = ref<string | null>(null);

const scriptsIn = (rows: readonly TreeNode<Row>[]): ScriptSummary[] =>
  rows.flatMap(({ data, children = [] }) => data.script ?? scriptsIn(children));

/** What something asked for on a row is about: all that is selected when the row is part of that */
function meantBy(node: TreeNode<Row>): ScriptSummary[] {
  if (!selection.value.includes(node.id)) return scriptsIn([node]);
  const selected = nodes.value.flatMap((category) => (selection.value.includes(category.id) ? [category] : (category.children ?? [])));
  return scriptsIn(selected.filter(({ id }) => selection.value.includes(id)));
}

/** Whether all that is in a category came built in, and so keeps its name: another reaches only what the user has made or changed */
const isBuiltIn = (category: string) => scripts.value.every((script) => script.category !== category || script.origin === 'shipped');

// ── What can be done with them ───────────────────────────────────────────────

const newItems: MenuItem[] = [
  { label: 'Action', icon: KIND_ICONS.action, run: () => void add('action') },
  { label: 'Prompt', icon: KIND_ICONS.prompt, run: () => void add('prompt') },
];
const importSome = () => void importChosen('script', run.importFiles);
const moreItems = (): MenuItem[] => [
  { label: 'Import…', icon: Upload, run: importSome },
  { label: query.value || kind.value !== 'all' ? 'Export these…' : 'Export all…', icon: Download, run: () => exportThese(shown.value) },
];

// It is there while a script is open too, so another can be made then
usePageCommands({
  'new-action': () => void add('action'),
  'new-prompt': () => void add('prompt'),
  'import': importSome,
  'export': () => exportThese(scripts.value),
});

function menuOf(node: TreeNode<Row> | undefined): MenuItem[] {
  if (!node) return [{ heading: 'New' }, ...newItems, { separator: true }, ...moreItems()];
  const { script, category } = node.data;
  const meant = meantBy(node);
  const removal = removalItem(meant, () => void remove(meant));
  return [
    ...(script && meant.length === 1
      ? [
          { label: 'Rename', icon: Pencil, shortcut: 'f2', run: () => (renaming.value = script.id) } as const,
          { label: 'Duplicate', icon: Copy, run: () => void duplicate(script) },
        ]
      : []),
    ...(!script
      ? [
          { label: 'Rename', icon: Pencil, shortcut: 'f2', disabled: isBuiltIn(category), run: () => (renaming.value = node.id) } as const,
          { label: 'Color', icon: Palette, items: colorItems(category) },
        ]
      : []),
    { label: 'Export…', icon: Download, run: () => exportThese(meant) },
    ...(removal ? [{ separator: true } as const, removal] : []),
  ];
}

async function add(kind: ScriptSummary['kind']) {
  const added = await run.add({ kind, ...FIRST_LINES[kind] });
  if (added.ok) emit('added', added.value);
  else notify({ kind: 'error', title: `Couldn't create the ${kind}`, text: added.failure.message });
}

async function duplicate({ id }: ScriptSummary) {
  const copied = await run.duplicate({ id });
  if (copied.ok) emit('added', copied.value);
  else notify({ kind: 'error', title: "Couldn't duplicate the script", text: copied.failure.message });
}

const exportThese = (scripts: readonly ScriptSummary[]) =>
  void exportChosen(
    'script',
    scripts.map(({ id }) => id),
    run.exportTo,
  );

async function rename({ data: { script, category } }: TreeNode<Row>, name: string) {
  const renamed = script
    ? await run.change({ id: script.id, changes: { label: name } })
    : await run.renameCategory({ from: category, to: name });
  if (!renamed.ok) notify({ kind: 'error', title: `Couldn't rename the ${script ? 'script' : 'category'}`, text: renamed.failure.message });
}

async function remove(meant: readonly ScriptSummary[]) {
  if (await askToRemove('script', meant)) {
    const removed = await run.remove({ ids: meant.map(({ id }) => id) });
    if (!removed.ok)
      notify({
        kind: 'error',
        title: `Couldn't delete or reset ${meant.length === 1 ? 'the script' : 'the scripts'}`,
        text: removed.failure.message,
      });
  }
}

const dotOf = (tag: TagNumber): FunctionalComponent => {
  const dot: FunctionalComponent = () => h(CategoryDot, { tag, class: 'mx-[3px]' });
  dot.inheritAttrs = false;
  return dot;
};
const DOTS = Object.fromEntries(Object.keys(TAG_NAMES).map((tag) => [tag, dotOf(Number(tag) as TagNumber)]));
const colorItems = (category: string): MenuItem[] =>
  Object.entries(TAG_NAMES).map(([tag, label]) => ({
    label,
    icon: DOTS[tag],
    checked: String(tagOf(category, settings.categoryColors)) === tag,
    run: () => void colors.set({ path: ['categoryColors', category], value: Number(tag) }),
  }));
</script>
