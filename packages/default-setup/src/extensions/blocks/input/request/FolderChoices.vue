<template>
  <div class="space-y-3">
    <p class="text-sm text-fg-muted">The folder you choose opens in Code too, and new threads work there.</p>
    <Switch
      v-if="request.worktree"
      v-model="inWorktree"
      label="Work in its own worktree"
      hint="The agent works in a separate copy, on its own branch, and leaves the folder as it is."
      :disabled="sending !== undefined"
    />
    <FolderList v-if="folders.length > 0" :folders="folders" :sent="sent?.path" :disabled="sending !== undefined" @choose="workIn" />
    <p v-else-if="settings && !selectDirectory" class="text-sm text-fg-muted">No projects yet</p>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="selectDirectory"
        :icon="FolderOpen"
        :loading="sent !== undefined && !folders.some(({ path }) => path === sent!.path)"
        :disabled="sending !== undefined"
        @click="browse"
        >{{ folders.length > 0 ? 'Another folder…' : 'Choose a folder…' }}</Button
      >
      <DeclineButton :sending="sending" @click="$emit('decline')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import Switch from '@apackdev/ui/design/Switch';
import { useAppSettings } from '#generated/fe.ts';
import type { FolderRequest, RequestAnswer } from '#features/agents/be/types.ts';
import { useBlockDraft } from '../parts/block-draft.ts';
import FolderList from '../parts/FolderList.vue';
import type { Sending } from './answering.ts';
import DeclineButton from './DeclineButton.vue';

/** Which folder shall it work in? One of the projects', or any other */
const { request, blockId, sending } = defineProps<{ request: FolderRequest; blockId: string; sending?: Sending }>();
const emit = defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'folder' }>]; decline: [] }>();

const { value: settings } = useAppSettings();
const inWorktree = useBlockDraft(blockId, 'worktree', false);
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'folder' ? sending : undefined));

const folders = computed(() =>
  (settings.value?.projects ?? []).flatMap(({ name, color, directories }) => directories.map((path) => ({ path, name, color }))),
);

// Only a window of the app can ask for one: a page in a browser has no such dialog
const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;

async function browse() {
  const path = await selectDirectory?.();
  if (path) workIn(path);
}

const workIn = (path: string) => emit('answer', { kind: 'folder', path, ...(request.worktree && { worktree: inWorktree.value }) });
</script>
