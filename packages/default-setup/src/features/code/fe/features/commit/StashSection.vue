<template>
  <FoldedSection
    v-model:query="query"
    :shown="list.length > 0"
    label="Stashes"
    search-label="Search stashes"
    :count="list.length"
    :found="words ? found.length : undefined"
  >
    <template #beside>
      <IconButton :icon="Trash2" label="Drop all stashes…" size="sm" @click="clear" />
    </template>
    <Tree
      label="Stashes"
      :nodes="found"
      :expanded="expanded"
      :row-height="SECTION_ROW"
      :menu="(node) => (node?.data.stash ? actionsOf(node.data.stash) : [])"
      file-names
      @update:expanded="toggle"
    >
      <template #name="{ node: { name, data } }">
        <SectionRow v-if="data.stash" :title="name" :about="aboutStash(data.stash)" />
        <SectionRow v-else :title="name" :about="data.file.path.slice(0, -name.length - 1)" :hint="data.file.path" />
      </template>
      <template #after="{ node: { data } }">
        <RowActions v-if="data.stash" :actions="actionsOf(data.stash)" />
        <LineCount v-else :count="data.file" />
      </template>
      <template #empty><p class="px-1.5 py-1 text-xs text-fg-muted">Nothing matches “{{ query.trim() }}”</p></template>
    </Tree>
  </FoldedSection>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { ArrowDownToLine, Check, Copy, Trash2 } from 'lucide-vue-next';
import type { ChangedFile, StashEntry } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import { useNow } from '@apackdev/ui/composables/useNow';
import IconButton from '@apackdev/ui/design/IconButton';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { formatRelativeTime } from '@apackdev/ui/format';
import { useState } from '#generated/fe.ts';
import { confirmWrite } from './confirmations.ts';
import FoldedSection from './FoldedSection.vue';
import LineCount from './LineCount.vue';
import RowActions, { type RowAction } from './RowActions.vue';
import SectionRow, { SECTION_ROW } from './SectionRow.vue';
import { useCommit } from './useCommit.ts';

/** The stashes there are, each with what it holds once it is opened */
const { whenAnswered, part } = useCommit();
const { state: stashes, send } = useState(() => part('stashes'));
send({ type: 'READ' });

type Stash = Read<StashEntry>;
type Row = { stash: Stash; file?: undefined } | { stash?: undefined; file: Read<ChangedFile> };

const list = computed(() => stashes.value?.data.list ?? []);

/** What it was stashed with, without the words git puts before that: `On main: ` or `WIP on main: ` */
const messageOf = ({ index, message }: Stash) => message.replace(/^On \S+:\s*/, '').replace(/^WIP on \S+\s*/, '') || `stash@{${index}}`;
const branchOf = ({ message }: Stash) => /^(?:On|WIP on)\s+(\S+?)[:,\s]/.exec(message)?.[1] ?? 'unknown';

const now = useNow();
const aboutStash = (stash: Stash) => `${stash.ref} · ${branchOf(stash)} · ${formatRelativeTime(stash.date, now.value)}`;

const query = ref('');
const words = computed(() => query.value.trim().toLowerCase());
const found = computed(() =>
  list.value
    .filter(({ ref: name, message }) => `${name} ${message}`.toLowerCase().includes(words.value))
    .map((stash): TreeNode<Row> => ({
      id: stash.ref,
      name: messageOf(stash),
      isBranch: true,
      children: stashes.value?.data.files[stash.index]?.map((file) => ({
        id: `${stash.ref} ${file.path}`,
        name: file.path.slice(file.path.lastIndexOf('/') + 1),
        data: { file },
      })),
      data: { stash },
    })),
);

/** Those whose files are shown, or on their way */
const expanded = computed(() =>
  list.value
    .filter(({ index }) => stashes.value?.data.files[index] || stashes.value?.pending.readFiles[index])
    .map(({ ref: name }) => name),
);
function toggle(ids: readonly string[]) {
  const toggled = list.value.find(({ ref: name }) => ids.includes(name) !== expanded.value.includes(name));
  if (toggled) send({ type: 'TOGGLE_FILES', index: toggled.index });
}

const actionsOf = (stash: Stash): RowAction[] => [
  { label: 'Copy message', icon: Copy, run: () => void window.electronAPI?.clipboard.writeText(messageOf(stash)) },
  { label: 'Apply (keep the stash)', icon: Check, run: () => send({ type: 'APPLY', index: stash.index }) },
  { label: 'Pop (apply and remove)', icon: ArrowDownToLine, run: () => send({ type: 'POP', index: stash.index }) },
  { label: 'Drop…', icon: Trash2, danger: true, run: () => void drop(stash.index) },
];

const drop = (index: number) =>
  whenAnswered(confirmWrite('Drop this stash?', 'It is removed without applying its changes.', 'Drop stash', 'Undo brings it back.'), () =>
    send({ type: 'DROP', index }),
  );

const clear = () =>
  whenAnswered(
    confirmWrite('Drop all stashes?', 'They are removed without applying their changes.', 'Drop all stashes', 'Undo brings them back.'),
    () => send({ type: 'CLEAR' }),
  );
</script>
