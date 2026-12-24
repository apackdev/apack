<template>
  <div class="shrink-0 p-1.5">
    <SearchBox v-model="typed" label="Branch to check out" size="sm" @keydown.enter="checkOutTyped" @keydown.down.prevent="tree?.focus()" />
  </div>
  <div class="min-h-0 overflow-y-auto px-1.5 pb-1.5">
    <div>
      <Tree
        ref="tree"
        label="Branches"
        :nodes="branches"
        :query="typed.trim()"
        :menu="(node) => (node ? branchActions(node.name) : [])"
        @open="emit('checkOut', $event.name)"
        @update:selection="askAboutMerge($event[0])"
      >
        <template #after="{ node }">
          <Tooltip v-if="standing[node.name]?.upstreamGone" text="What it followed is gone from the remote">
            <span class="shrink-0 text-2xs text-warning">gone</span>
          </Tooltip>
          <Tooltip v-else-if="moved(node.name)" :text="`Against ${standing[node.name]?.upstream}`">
            <span class="shrink-0 text-2xs tabular-nums text-fg-subtle">{{ moved(node.name) }}</span>
          </Tooltip>
          <RowActions :actions="branchActions(node.name)" @pointerenter="askAboutMerge(node.name)" />
        </template>
        <template #empty>
          <p class="px-1.5 py-1 text-xs text-fg-muted">
            {{ typed.trim() ? `No branches match “${typed.trim()}”. Enter checks it out.` : 'No branches yet' }}
          </p>
        </template>
      </Tree>
    </div>
    <template v-if="tags.length > 0 && !typed.trim()">
      <h3 class="mt-1.5 border-t border-line px-1.5 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wide text-fg-subtle">Tags</h3>
      <div>
        <Tree label="Tags" :nodes="tags" :menu="(node) => (node ? tagActions(node.name) : [])">
          <template #after="{ node }">
            <span class="shrink-0 font-mono text-2xs text-fg-subtle">{{ node.data.slice(0, 7) }}</span>
            <RowActions :actions="tagActions(node.name)" />
          </template>
        </Tree>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { Check, GitBranch, GitMerge, GitPullRequestArrow, Pencil, Tag, Trash2, Upload } from 'lucide-vue-next';
import SearchBox from '@apackdev/ui/design/SearchBox';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { useState } from '#generated/fe.ts';
import { foretell } from './remotes.ts';
import RowActions, { type RowAction } from './RowActions.vue';
import { useCommit } from './useCommit.ts';

/** The branches and tags there are, with what can be done with each. What is chosen is done by whoever shows this */
const typed = defineModel<string>('typed', { required: true });
const emit = defineEmits<{
  checkOut: [name: string];
  start: [kind: 'merge' | 'rebase', target: string];
  rename: [name: string];
  pushTag: [name: string];
  deleteTag: [name: string];
}>();

const { status, part } = useCommit();
const { state: remotes, send } = useState(() => part('remotes'));
const tree = useTemplateRef('tree');
// One made or deleted elsewhere is in it by the time it is looked at
send({ type: 'READ' });

const standing = computed(() => remotes.value?.data.standing ?? {});
const branches = computed(() => {
  const words = typed.value.trim().toLowerCase();
  const named = (remotes.value?.data.branches ?? []).filter((name) => name.toLowerCase().includes(words));
  return named.map((name): TreeNode<undefined> => {
    const isCurrent = name === status.value?.branch;
    return { id: name, name, icon: isCurrent ? Check : GitBranch, isCurrent, data: undefined };
  });
});
const tags = computed(() =>
  (remotes.value?.data.tags ?? []).map(({ name, commit }): TreeNode<string> => ({ id: name, name, icon: Tag, data: commit })),
);

/** The commits a branch has over the one it follows, and those it lacks: `↑2 ↓1` */
function moved(name: string): string {
  const { ahead = 0, behind = 0 } = standing.value[name] ?? {};
  return [...(ahead ? [`↑${ahead}`] : []), ...(behind ? [`↓${behind}`] : [])].join(' ');
}

/** Has git say what merging a branch in would do, before that is asked for */
function askAboutMerge(name: string | undefined) {
  if (name !== undefined && name !== status.value?.branch) send({ type: 'PREVIEW_MERGE', target: name });
}

function branchActions(name: string): RowAction[] {
  const current = status.value?.branch;
  const isLocal = name === current || name in standing.value;
  const rename = { label: `Rename ${name}`, icon: Pencil, run: () => emit('rename', name) };
  if (name === current) return [rename];
  const disabled = Boolean(remotes.value?.pending.startOperation || status.value?.operation);
  const asked = remotes.value?.data.mergePreview;
  const foretold = asked?.target === name ? foretell(asked.preview) : undefined;
  return [
    ...(isLocal ? [rename] : []),
    {
      label: `Merge ${name} into ${current}${foretold ? `: ${foretold}` : ''}`,
      icon: GitMerge,
      disabled,
      run: () => emit('start', 'merge', name),
    },
    { label: `Rebase ${current} onto ${name}`, icon: GitPullRequestArrow, disabled, run: () => emit('start', 'rebase', name) },
  ];
}

function tagActions(name: string): RowAction[] {
  const { tagBusy } = remotes.value?.data ?? {};
  const isBusy = (doing: 'pushTag' | 'deleteTag') => tagBusy === name && remotes.value?.pending[doing] === true;
  return [
    {
      label: `Push ${name}`,
      icon: Upload,
      isBusy: isBusy('pushTag'),
      disabled: Boolean(tagBusy) && !isBusy('pushTag'),
      run: () => emit('pushTag', name),
    },
    {
      label: `Delete ${name} here`,
      icon: Trash2,
      isBusy: isBusy('deleteTag'),
      disabled: Boolean(tagBusy) && !isBusy('deleteTag'),
      run: () => emit('deleteTag', name),
    },
  ];
}

/** Exactly what was typed, which may be no branch here yet: git finds one of a remote's by it too */
function checkOutTyped(event: KeyboardEvent) {
  const name = typed.value.trim();
  if (event.isComposing || !name) return;
  event.preventDefault();
  emit('checkOut', name);
}
</script>
