<template>
  <div class="space-y-3">
    <Switch
      v-if="request.worktree"
      v-model="inWorktree"
      label="In a worktree of its own"
      hint="It works on a copy beside the folder, on a branch of its own"
      :disabled="sending !== undefined"
    />
    <ul v-if="folders.length > 0" class="max-h-72 overflow-y-auto rounded-lg border border-line bg-surface p-1">
      <li v-for="({ path, project, color }, index) in folders" :key="index">
        <RowButton :disabled="sending !== undefined" @click="workIn(path)">
          <template #icon>
            <span class="flex w-3.5 shrink-0 justify-center" aria-hidden="true">
              <Spinner v-if="sent?.path === path" size="sm" />
              <span v-else class="size-2.5 rounded-full" :style="{ backgroundColor: color }" />
            </span>
          </template>
          <span class="block truncate text-fg">{{ project }}</span>
          <span class="block truncate text-xs text-fg-subtle" :title="path">{{ path }}</span>
        </RowButton>
      </li>
    </ul>
    <p v-else-if="settings && !selectDirectory" class="text-sm text-fg-muted">There is no project yet, whose folder it could work in.</p>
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
import { useSurfaceDraft } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import RowButton from '@apackdev/ui/design/RowButton';
import Spinner from '@apackdev/ui/design/Spinner';
import Switch from '@apackdev/ui/design/Switch';
import { ref as featureRef } from '#generated/ref.ts';
import { useAppSettings } from '#generated/settings-fe.ts';
import type { FolderRequest, RequestAnswer } from '#features/agents/be/types.ts';
import type { Sending } from './answering.ts';
import DeclineButton from './DeclineButton.vue';

/** Which folder shall it work in? One of the projects', or any other */
const { request, blockId, sending } = defineProps<{ request: FolderRequest; blockId: string; sending?: Sending }>();
const emit = defineEmits<{ answer: [answer: Extract<RequestAnswer, { kind: 'folder' }>]; decline: [] }>();

const { value: settings } = useAppSettings();
const inWorktree = useSurfaceDraft(featureRef('threads'), `request:${blockId}:worktree`, false);
const sent = computed(() => (typeof sending === 'object' && sending.kind === 'folder' ? sending : undefined));

const folders = computed(() =>
  (settings.value?.projects ?? []).flatMap(({ name, color, directories }) => directories.map((path) => ({ path, project: name, color }))),
);

// Only a window of the app can ask for one: a page in a browser has no such dialog
const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;

async function browse() {
  const path = await selectDirectory?.();
  if (path) workIn(path);
}

const workIn = (path: string) => emit('answer', { kind: 'folder', path, ...(request.worktree && { worktree: inWorktree.value }) });
</script>
