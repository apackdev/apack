<template>
  <Example of="Tree">
    <div class="h-60 w-full overflow-y-auto">
      <Tree
        v-model:expanded="expanded"
        v-model:selection="selection"
        label="Files"
        :nodes="FILES"
        multiple
        renamable
        file-names
        movable
        :menu="menuOf"
      >
        <template #after="{ node }"><Badge v-if="node.data === 'changed'" tone="warning">M</Badge></template>
      </Tree>
    </div>
  </Example>
  <Example of="Tree, with 2,000 rows">
    <SearchBox v-model="query" class="w-full" size="sm" label="Search rows" />
    <div class="h-44 w-full overflow-y-auto"><Tree v-model:expanded="opened" label="Rows" :nodes="found" :query="query" /></div>
  </Example>
  <Example of="TabStrip" wide stacked>
    <TabStrip
      label="Open files"
      :tabs="tabs"
      :active="active"
      :groups="groups"
      movable
      pinnable
      renamable
      add-label="New file"
      @select="active = $event"
      @close="tabs = tabs.filter(({ id }) => !$event.includes(id))"
      @keep="change($event, { isPreview: false })"
      @rename="(id, name) => change(id, { name })"
      @move="tabs = moveTab(tabs, $event)"
      @change-group="changeGroup"
      @add="tabs = [...tabs, { id: String(tabs.length + 1), name: 'untitled' }]"
    />
  </Example>
  <Example of="ReorderList">
    <ReorderList :items="steps" :name-of="({ name }) => name" class="w-full" @reorder="steps = $event">
      <template #default="{ item, handle }">
        <div class="flex items-center gap-2 py-1"><ReorderHandle v-bind="handle" />{{ item.name }}</div>
      </template>
    </ReorderList>
  </Example>
  <Example of="NamesToRemove">
    <NamesToRemove label="Trusted folders" :names="trusted" class="w-full" @remove="trusted = trusted.filter((name) => name !== $event)" />
  </Example>
  <Example of="ReorderHandle"><ReorderHandle name="Water the garden" :index="0" :count="1" /></Example>
  <Example of="ScrollToBottomFob" stacked>
    <div class="relative rounded-md border border-line">
      <div ref="lines" class="h-28 overflow-y-auto p-2 font-mono text-xs text-fg-muted" @scroll="look">
        <p v-for="line in 30" :key="line">{{ line }} of 30 passed</p>
      </div>
      <ScrollToBottomFob :visible="!isAtEnd" @click="lines && scrollToEnd(lines)" />
    </div>
  </Example>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { FileText, Pencil, Terminal, Trash2 } from 'lucide-vue-next';
import Badge from '@apackdev/ui/design/Badge';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import NamesToRemove from '@apackdev/ui/design/NamesToRemove';
import ReorderHandle from '@apackdev/ui/design/ReorderHandle';
import ReorderList from '@apackdev/ui/design/ReorderList';
import ScrollToBottomFob from '@apackdev/ui/design/ScrollToBottomFob';
import { scrollToEnd } from '@apackdev/ui/composables/scrollToEnd';
import SearchBox from '@apackdev/ui/design/SearchBox';
import TabStrip, { moveTab, type StripGroup, type StripTab } from '@apackdev/ui/design/TabStrip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import Example from './Example.vue';

type FileState = 'changed' | undefined;
const file = (name: string, data?: FileState): TreeNode<FileState> => ({ id: name, name, icon: FileText, data });

const FILES: TreeNode<FileState>[] = [
  { id: 'src', name: 'src', data: undefined, children: [file('main.ts', 'changed'), file('style.css'), file('types.ts')] },
  { id: 'tests', name: 'tests', data: undefined, children: [] },
  { id: 'dist', name: 'dist', data: undefined, isBranch: true, isFaint: true, problem: "It can't be read" },
  file('package.json'),
  file('README.md'),
];
const ROWS: TreeNode[] = Array.from({ length: 40 }, (_, folder) => ({
  id: `${folder}`,
  name: `Folder ${folder + 1}`,
  data: undefined,
  children: Array.from({ length: 49 }, (_, row) => ({
    id: `${folder}-${row}`,
    name: `Row ${folder * 49 + row + 1}`,
    icon: FileText,
    data: undefined,
  })),
}));

const expanded = ref<readonly string[]>(['src', 'dist']);
const selection = ref<readonly string[]>(['main.ts']);
const query = ref('');
const opened = ref<readonly string[]>(ROWS.map(({ id }) => id));
const found = computed(() => {
  const words = query.value.trim().toLowerCase();
  const isFound = ({ name }: TreeNode) => name.toLowerCase().includes(words);
  return ROWS.map((folder) => ({ ...folder, children: folder.children?.filter(isFound) })).filter(
    (folder) => isFound(folder) || folder.children?.length,
  );
});
const menuOf = (node: TreeNode<FileState> | undefined): MenuItem[] =>
  node
    ? [
        { label: 'Rename', icon: Pencil },
        { label: 'Delete', icon: Trash2, danger: true },
      ]
    : [{ label: 'New file' }];

const groups = ref<StripGroup[]>([{ id: 'docs', name: 'Docs', color: 'purple' }]);
const tabs = ref<StripTab[]>([
  { id: 'overview', name: 'Overview', isPinned: true },
  { id: 'main', name: 'main.ts', icon: FileText },
  { id: 'style', name: 'style.css', icon: FileText, isUnsaved: true },
  { id: 'readme', name: 'README.md', icon: FileText, group: 'docs' },
  { id: 'guide', name: 'guide.md', icon: FileText, group: 'docs' },
  { id: 'types', name: 'types.ts', icon: FileText, isPreview: true },
  { id: 'terminal', name: 'npm test', icon: Terminal, isBusy: true },
]);
const active = ref<string | undefined>('main');
function change(id: string, to: Partial<StripTab>) {
  tabs.value = tabs.value.map((tab) => (tab.id === id ? { ...tab, ...to } : tab));
}
function changeGroup(id: string, to: Partial<StripGroup>) {
  groups.value = groups.value.map((group) => (group.id === id ? { ...group, ...to } : group));
}

const trusted = ref<readonly string[]>(['/Users/ada/work/engine', '/Users/ada/work/notes']);
const steps = ref<readonly { name: string }[]>([{ name: 'Install' }, { name: 'Build' }, { name: 'Test' }]);

const lines = useTemplateRef('lines');
const isAtEnd = ref(false);
const look = () => {
  const { scrollHeight, scrollTop, clientHeight } = lines.value!;
  isAtEnd.value = scrollHeight - scrollTop - clientHeight < 1;
};
</script>
