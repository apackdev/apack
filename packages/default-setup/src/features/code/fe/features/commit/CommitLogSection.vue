<template>
  <FoldedSection
    v-model:open="isOpen"
    v-model:query="query"
    :shown="commits.length > 0 || Boolean(path)"
    label="Commits"
    search-label="Search commits"
    :count="commits.length"
    :found="words ? found.length : undefined"
  >
    <template #beside>
      <IconButton :icon="RefreshCw" label="Refresh commits" size="sm" @click="send({ type: 'READ' })" />
    </template>
    <!-- A file's history, followed across its renames, until all of it is asked for again -->
    <div v-if="path" class="flex items-center gap-2 px-1.5 pb-1 text-xs text-fg-muted" data-testid="file-history">
      <Tooltip :text="path" side="right" repeats>
        <span class="min-w-0 flex-1 truncate">History of {{ path }}</span>
      </Tooltip>
      <Button size="sm" variant="ghost" @click="send({ type: 'SHOW_ALL' })">Whole history</Button>
    </div>
    <Tree label="Commits" :nodes="found" :row-height="SECTION_ROW" :menu="(node) => (node ? actionsOf(node.data.commit) : [])">
      <!-- The lanes run between neighbours of the whole history. What a search finds and what changed one file are none -->
      <template v-if="!words && !path" #icon="{ node }">
        <HistoryGraph :row="node.data.lanes" :width="lanesDrawn" :height="SECTION_ROW" />
      </template>
      <template #name="{ node }">
        <SectionRow :title="node.data.commit.subject" :about="aboutCommit(node.data.commit)">
          <Tooltip v-if="node.data.commit.refs.length > 0" :text="node.data.commit.refs.join(', ')" repeats>
            <Badge tone="info" class="max-w-32">{{ node.data.commit.refs[0]!.replace(/^HEAD -> /, '') }}</Badge>
          </Tooltip>
        </SectionRow>
      </template>
      <template #after="{ node }"><RowActions :actions="actionsOf(node.data.commit)" /></template>
      <template #empty><p class="px-1.5 py-1 text-xs text-fg-muted">No commits match “{{ query.trim() }}”</p></template>
    </Tree>
    <Button v-if="history?.data.nextPage && !words" size="sm" variant="ghost" class="mt-1" @click="send({ type: 'READ_MORE' })"
      >Load more</Button
    >
  </FoldedSection>

  <Dialog
    :open="rewording !== null"
    title="Reword commit"
    action="Reword"
    :busy="isRewriting"
    :action-disabled="!newMessage.trim()"
    @update:open="send({ type: 'CANCEL_REWORD' })"
    @submit="reword"
  >
    <Spinner v-if="rewording?.message === null" label="Loading its message…" />
    <TextArea v-else v-model="newMessage" label="Commit message" hide-label :rows="5" data-testid="reword-message" />
    <p v-if="whyNotReworded" role="alert" class="mt-2 whitespace-pre-wrap break-words text-xs text-danger">{{ whyNotReworded }}</p>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Cherry, Copy, FoldVertical, Pencil, RefreshCw, RotateCw, Tag, Trash2, Undo2 } from 'lucide-vue-next';
import type { HistoryCommit } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import { ask, notify } from '@apackdev/sdk/fe';
import { useNow } from '@apackdev/ui/composables/useNow';
import Badge from '@apackdev/ui/design/Badge';
import Button from '@apackdev/ui/design/Button';
import Dialog from '@apackdev/ui/design/Dialog';
import IconButton from '@apackdev/ui/design/IconButton';
import Spinner from '@apackdev/ui/design/Spinner';
import TextArea from '@apackdev/ui/design/TextArea';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { formatRelativeTime } from '@apackdev/ui/format';
import { useState } from '#generated/fe.ts';
import { laneRows, type LaneRow } from '../../utils/history-lanes.ts';
import { confirmWrite } from './confirmations.ts';
import FoldedSection from './FoldedSection.vue';
import HistoryGraph from './HistoryGraph.vue';
import RowActions, { type RowAction } from './RowActions.vue';
import SectionRow, { SECTION_ROW } from './SectionRow.vue';
import { useCommit } from './useCommit.ts';

/** The commits of what is checked out, or those that changed one file, and what is done to one of them */
const { commit: open, whenAnswered, part } = useCommit();
const { state: history, send } = useState(() => part('history'));
const { send: sendRemotes } = useState(() => part('remotes'));

type Commit = Read<HistoryCommit>;

const commits = computed(() => history.value?.data.commits ?? []);
/** The file whose history it is, where it is not that of everything */
const path = computed(() => history.value?.data.path);

const isOpen = ref(false);
// A file's history is asked for elsewhere, to be seen here
watch(
  path,
  (asked) => {
    if (asked) isOpen.value = true;
  },
  { immediate: true },
);

const query = ref('');
const words = computed(() => query.value.trim().toLowerCase());
const lanes = computed(() => laneRows(commits.value));
/** Past so many lanes there is no room for the words beside them */
const lanesDrawn = computed(() => Math.min(lanes.value.at(-1)?.width ?? 1, 8));
const found = computed(() =>
  commits.value.flatMap((commit, index): TreeNode<{ commit: Commit; lanes: LaneRow }>[] => {
    const { hash, subject, authorName, refs } = commit;
    const said = [subject, hash.slice(0, 7), authorName, ...refs].join(' ').toLowerCase();
    return said.includes(words.value) ? [{ id: hash, name: subject, data: { commit, lanes: lanes.value[index]! } }] : [];
  }),
);

const now = useNow();
const aboutCommit = ({ hash, authorName, date }: Commit) => `${hash.slice(0, 7)} · ${authorName} · ${formatRelativeTime(date, now.value)}`;

/** Those that what is checked out holds. A commit comes before its parents */
const inCheckout = computed(() => {
  const held = new Set<string>();
  for (const { hash, parents, refs } of commits.value) {
    if (refs.some((ref) => ref === 'HEAD' || ref.startsWith('HEAD ->'))) held.add(hash);
    if (held.has(hash)) for (const parent of parents) held.add(parent);
  }
  return held;
});

function actionsOf({ hash, parents }: Commit): RowAction[] {
  const isHeld = inCheckout.value.has(hash);
  const resettingTo = history.value?.data.resettingTo;
  return [
    // A merge, or the first commit of all, has no one commit before it to be written upon anew
    ...(isHeld && parents.length === 1
      ? [
          { label: 'Reword this commit', icon: Pencil, run: () => send({ type: 'START_REWORD', hash }) },
          {
            label: 'Fold into the one before, whose message stays',
            icon: FoldVertical,
            run: () => send({ type: 'REWRITE', hash, action: 'squash' }),
          },
          {
            label: 'Drop this commit, keeping those after it',
            icon: Trash2,
            run: () => send({ type: 'REWRITE', hash, action: 'drop' }),
          },
        ]
      : []),
    { label: 'Tag this commit', icon: Tag, run: () => void tag(hash) },
    ...(isHeld
      ? []
      : [
          {
            label: 'Pick this commit onto what is checked out',
            icon: Cherry,
            run: () => sendRemotes({ type: 'START_OPERATION', kind: 'cherry-pick', target: hash }),
          },
        ]),
    { label: 'Revert this commit', icon: Undo2, run: () => void revert(hash) },
    {
      label: 'Reset to this commit',
      icon: RotateCw,
      isBusy: resettingTo === hash,
      disabled: Boolean(resettingTo) && resettingTo !== hash,
      run: () => void reset(hash),
    },
    { label: 'Copy commit hash', icon: Copy, run: () => copyHash(hash) },
  ];
}

const tag = (hash: string) =>
  whenAnswered(ask({ title: 'Tag this commit', label: 'Tag name', action: 'Create tag' }), (name) =>
    sendRemotes({ type: 'CREATE_TAG', name, commit: hash }),
  );

const revert = (hash: string) =>
  whenAnswered(
    confirmWrite(
      'Revert commit',
      `Are you sure you want to revert commit ${hash.slice(0, 7)}? This will create a new commit that undoes the changes.`,
      'Revert commit',
      'Reverting the new commit brings the changes back.',
    ),
    () => send({ type: 'REVERT', hash }),
  );

const reset = (hash: string) =>
  whenAnswered(
    confirmWrite(
      'Reset to commit',
      `Reset the branch to ${hash.slice(0, 7)}? The commits after it leave the branch, and what they changed stays in the files, unstaged.`,
      'Reset to commit',
      'Undo puts the branch back where it was.',
    ),
    () => send({ type: 'RESET_TO', hash }),
  );

function copyHash(hash: string) {
  void window.electronAPI?.clipboard.writeText(hash);
  notify({ kind: 'success', title: 'Copied', text: 'Commit hash copied to clipboard' });
}

// The message a commit gets in place of its own, which is there to begin with once it was read. The dialog stays until
// the commit has it, and says why where git refuses, so that nothing typed is lost
const rewording = computed(() => history.value?.data.rewording ?? null);
const newMessage = ref('');
const isAsked = ref(false);
watch(
  () => rewording.value?.message,
  (message) => {
    newMessage.value = message ?? '';
    isAsked.value = false;
  },
);
const isRewriting = computed(() => (history.value?.pending.rewrite ?? 0) > 0);
const whyNotReworded = computed(() => (isAsked.value && !isRewriting.value ? open.value?.data.failure?.message : undefined));

function reword() {
  if (!rewording.value) return;
  isAsked.value = true;
  send({ type: 'REWRITE', hash: rewording.value.hash, action: 'reword', message: newMessage.value });
}
</script>
