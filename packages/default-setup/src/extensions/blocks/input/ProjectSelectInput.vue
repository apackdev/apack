<template>
  <GivenAnswer v-if="disabled && response" :response="response" :name-of="nameOf" :lead="displayText" />
  <p v-else-if="folders.length === 0" class="text-sm text-fg-muted">There is no project yet</p>
  <FolderList v-else :folders="folders" :disabled="disabled" @choose="$emit('submit', $event)" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { BlockResponse } from '#features/threads/be/types.ts';
import FolderList from './parts/FolderList.vue';
import GivenAnswer from './parts/GivenAnswer.vue';

// It holds nothing that isn't sent, so which block it is makes no difference to it
defineOptions({ inheritAttrs: false });

/** Asks for one of the projects. Its first folder is the answer */
const { projects, response } = defineProps<{
  projects: Array<{ name: string; directories?: string[]; color?: string }>;
  /** What was asked for, once it is answered */
  displayText?: string;
  disabled?: boolean;
  response?: BlockResponse | null;
}>();
defineEmits<{ submit: [path: string] }>();

const folders = computed(() =>
  projects.flatMap(({ name, directories = [], color = '#3b82f6' }) => directories.slice(0, 1).map((path) => ({ path, name, color }))),
);

/** The folder with the project it is of */
function nameOf(folder: string) {
  const project = folders.value.find(({ path }) => path === folder);
  return project ? `${project.name}: ${folder}` : folder;
}
</script>
