<template>
  <EmptyState v-if="files.length === 0 && !content.turn" :icon="FileDiff" title="No changes" text="This diff holds no files." />
  <div v-else class="flex h-full min-h-0 overflow-hidden rounded-lg border border-line bg-surface">
    <div class="flex w-60 shrink-0 flex-col border-r border-line bg-base">
      <p class="flex h-8 shrink-0 items-center border-b border-line px-3 text-xs text-fg-subtle">{{ content.summary || 'No changes' }}</p>
      <div class="min-h-0 flex-1 overflow-y-auto">
        <Tree v-if="files.length > 0" v-model:selection="selection" label="Changed files" :nodes="nodes" class="p-1.5">
          <template #icon="{ node }"><ChangeIcon :change="node.data.changeType" /></template>
          <template #name="{ node }">
            <Tooltip :text="node.data.path" side="right" repeats>
              <span class="min-w-0 flex-1 truncate">
                <span class="text-fg">{{ node.name }}</span>
                <span class="ml-1.5 text-xs text-fg-muted">{{ folderOf(node.data.path) }}</span>
              </span>
            </Tooltip>
          </template>
          <template #after="{ node }">
            <span class="flex shrink-0 gap-1 text-2xs tabular-nums">
              <span v-if="node.data.added" class="text-success">+{{ node.data.added }}</span>
              <span v-if="node.data.removed" class="text-danger">−{{ node.data.removed }}</span>
            </span>
          </template>
        </Tree>
      </div>
      <!-- An agent's turn: every file it changed, whatever wrote it, and the offer to take the turn back whole -->
      <div v-if="content.turn" class="max-h-[60%] shrink-0 space-y-2 overflow-y-auto border-t border-line p-3 text-xs">
        <p class="text-fg-subtle">
          This turn {{ content.turn.changes.length === 1 ? 'changed one file' : `changed ${content.turn.changes.length} files` }}
        </p>
        <ul class="space-y-1">
          <li v-for="{ path, change } in content.turn.changes" :key="path" class="flex items-center gap-1.5 text-fg-muted">
            <ChangeIcon :change="change" />
            <Tooltip :text="path" side="right" repeats><span class="truncate">{{ nameOf(path) }}</span></Tooltip>
          </li>
        </ul>
        <p v-if="content.turn.takenBack" class="text-fg-subtle">Taken back: the files are as they were before this turn.</p>
        <!-- Some of its files may hold the user's own work: taking the turn back loses that, so it is asked about by name -->
        <div
          v-else-if="asked.length > 0"
          role="group"
          aria-label="What taking it back would lose"
          class="space-y-2 rounded-md bg-warning/10 p-2"
        >
          <div v-for="{ why, paths } in asked" :key="why" class="space-y-1">
            <p class="text-warning">{{ why }}</p>
            <p v-for="path in paths" :key="path" class="break-words text-fg">{{ path }}</p>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <Button size="sm" variant="solid" tone="danger" @click="takeBack(asked.flatMap(({ paths }) => paths))">Take back anyway</Button>
            <Button size="sm" @click="keptChanges = true">Keep them</Button>
          </div>
        </div>
        <template v-else-if="content.turn.changes.length > 0">
          <p v-if="content.turn.notTakenBack" class="text-danger">Could not be taken back: {{ content.turn.notTakenBack }}</p>
          <Button size="sm" :icon="Undo2" @click="takeBack()">Take back this turn</Button>
        </template>
      </div>
    </div>

    <div class="flex min-w-0 flex-1 flex-col">
      <template v-if="selectedFile">
        <p class="flex h-8 shrink-0 items-center border-b border-line px-3 text-xs text-fg-muted">
          <span class="truncate">{{ selectedFile.path }}</span>
        </p>
        <DiffEditor
          :key="selectedFile.path"
          class="min-h-0 flex-1"
          inline
          readonly
          :original="versions.original"
          :modified="versions.modified"
          :language="getLanguageFromPath(selectedFile.path)"
          :label="`Changes to ${selectedFile.path}`"
        />
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { tell } from '#generated/events.ts';
import { useState } from '#generated/state-fe.ts';
import { FileDiff, Undo2 } from 'lucide-vue-next';
import type { ArtifactItem } from '@apackdev/sdk/artifacts';
import type { DiffArtifactContent } from '#features/threads/be/types.ts';
import Button from '@apackdev/ui/design/Button';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import EmptyState from '@apackdev/ui/design/EmptyState';
import Tooltip from '@apackdev/ui/design/Tooltip';
import Tree, { type TreeNode } from '@apackdev/ui/design/Tree';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import ChangeIcon from './change-icon.vue';
import { patchVersions } from './patch-versions.ts';

type DiffFile = DiffArtifactContent['files'][number];

const props = defineProps<{
  artifact: ArtifactItem<DiffArtifactContent>;
}>();

const content = computed(() => props.artifact.content);
const files = computed(() => content.value.files);

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
/** The folder a file is in, by its last names, which tell files apart */
const folderOf = (path: string) => {
  const folders = path.split('/').slice(0, -1);
  return folders.length > 2 ? `…/${folders.slice(-2).join('/')}` : folders.join('/');
};

const nodes = computed<TreeNode<DiffFile>[]>(() => files.value.map((file) => ({ id: file.path, name: nameOf(file.path), data: file })));

/** The path of the file whose changes are shown: the first one's until another is chosen */
const chosen = ref<string>();
const selectedFile = computed<DiffFile | undefined>(() => files.value.find(({ path }) => path === chosen.value) ?? files.value[0]);
const selection = computed({
  get: () => (selectedFile.value ? [selectedFile.value.path] : []),
  set: ([path]) => (chosen.value = path),
});

const { child } = useState('threads');
const { state: activeChat } = useState(() => child('activeChat'));
const currentThread = computed(() => activeChat.value?.data.currentThread ?? null);

/** The user chose to keep what they were asked about; asking for the turn again asks about it again */
const keptChanges = ref(false);
/** The files the user is being asked whether to lose what they may have done to, by why they are asked */
const asked = computed(() => {
  const { changedSince = [], changedDuring = [] } = (!keptChanges.value && content.value.turn) || {};
  return [
    {
      why: `${changedSince.length === 1 ? 'This file was' : 'These files were'} changed after this turn. Taking it back loses those changes:`,
      paths: changedSince,
    },
    {
      why: `You, or a command the agent ran, changed ${changedDuring.length === 1 ? 'this file' : 'these files'} during this turn. Taking it back loses those changes:`,
      paths: changedDuring,
    },
  ].filter(({ paths }) => paths.length > 0);
});

/**
 * Asks for the turn to be taken back, through the flows: the files it changed go back as they were when it started.
 * `overwrite` names the files they were asked about and agreed to lose
 */
function takeBack(overwrite?: string[]) {
  const threadId = currentThread.value?.id;
  if (!content.value.turn || !threadId) return;
  keptChanges.value = false;
  tell('threads', {
    type: 'FORWARD_BRAIN_EVENT',
    eventType: 'user.turn.takeBack',
    payload: { threadId, artifactId: props.artifact.id, ...(overwrite && { overwrite }) },
  });
}

const versions = computed(() => patchVersions(selectedFile.value?.patch ?? ''));
</script>
