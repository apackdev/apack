<template>
  <div class="min-h-0 flex-1 overflow-y-auto">
    <EmptyState :icon="FolderOpen" title="No folder open" text="Choose one to work in, or open a project.">
      <Button variant="solid" tone="accent" @click="chooseFolder">Choose a folder…</Button>
    </EmptyState>
    <section v-if="projects.length > 0" class="mx-auto max-w-60 px-3 pb-6" aria-label="Projects">
      <h3 class="px-2 pb-1 text-2xs font-semibold uppercase tracking-wide text-fg-subtle">Projects</h3>
      <RowButton v-for="{ name, color, directories } in projects" :key="name" @click="openFolder(directories[0]!)">
        <template #icon><span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: color }" /></template>
        {{ name }}
      </RowButton>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import RowButton from '@apackdev/ui/design/RowButton';
import { useAppSettings } from '#generated/fe.ts';
import { useOpenFolder } from './useOpenFolder.ts';

/** In place of a panel that is over a folder, while none is open */
const { chooseFolder, openFolder } = useOpenFolder();

const { value: settings } = useAppSettings();
const projects = computed(() => (settings.value?.projects ?? []).filter(({ directories }) => directories.length > 0));
</script>
