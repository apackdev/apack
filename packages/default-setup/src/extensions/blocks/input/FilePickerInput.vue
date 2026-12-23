<template>
  <div v-if="disabled && response" class="space-y-1">
    <GivenAnswer v-for="(answer, index) in [response].flat()" :key="index" :response="answer" :lead="displayText" />
  </div>
  <div v-else ref="picker" class="space-y-2">
    <ul v-if="paths.length > 0" class="rounded-lg border border-line bg-surface p-1">
      <li v-for="(path, index) in paths" :key="path" class="flex min-h-7 min-w-0 items-center justify-between gap-2 pl-2 text-sm text-fg">
        <PathText :path="path" />
        <IconButton :icon="X" :label="`Remove ${path}`" :disabled="disabled || isSent" @click="remove(index)" />
      </li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <Button v-if="paths.length > 0" variant="solid" tone="accent" :disabled="disabled || isSent" @click="submit">Submit</Button>
      <Button v-if="selectPath" :icon="FolderOpen" :loading="isSent" :disabled="disabled" @click="browse">Choose {{ wanted }}…</Button>
      <p v-else-if="!disabled" class="text-sm text-fg-muted">The app's own window is needed to choose {{ wanted }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { FolderOpen, X } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import type { BlockResponse } from '#features/threads/be/types.ts';
import PathText from '../display/PathText.vue';
import { useBlockDraft } from './parts/block-draft.ts';
import GivenAnswer from './parts/GivenAnswer.vue';

/** Asks for a file or a folder, or for several, chosen in the system's own dialog */
const {
  blockId,
  fileType = 'both',
  allowMultiple,
  modelValue,
  disabled,
  response,
} = defineProps<{
  blockId: string;
  fileType?: 'file' | 'directory' | 'both';
  allowMultiple?: boolean;
  /** What is chosen to begin with */
  modelValue?: string | string[];
  /** What was asked for, once it is answered */
  displayText?: string;
  disabled?: boolean;
  response?: BlockResponse | null;
}>();
const emit = defineEmits<{ submit: [answer: string | string[]] }>();

const NAMES = {
  file: { one: 'a file', several: 'files' },
  directory: { one: 'a folder', several: 'folders' },
  both: { one: 'a file or a folder', several: 'files or folders' },
};
const wanted = computed(() => NAMES[fileType][allowMultiple ? 'several' : 'one']);

const paths = useBlockDraft(blockId, 'paths', [modelValue ?? []].flat());
/** On its way, until the chat says that it is answered */
const isSent = ref(false);
watch(
  () => disabled,
  () => (isSent.value = false),
);

// Only a window of the app can ask for one: a page in a browser has no such dialog
const selectPath = window.electronAPI?.fileUtils.selectPath;

/** What is chosen in the dialog answers at once */
async function browse() {
  const chosen = await selectPath?.({ type: fileType, allowMultiple });
  if (!chosen) return;
  paths.value = allowMultiple ? [...new Set([...paths.value, ...[chosen].flat()])] : [chosen].flat().slice(0, 1);
  submit();
}

const picker = useTemplateRef<HTMLElement>('picker');

/** The focus goes on to the button that has taken its place: the next one's, or what comes after the last */
async function remove(index: number) {
  paths.value = paths.value.filter((_, at) => at !== index);
  await nextTick();
  picker.value?.querySelectorAll('button')[index]?.focus();
}

function submit() {
  isSent.value = true;
  emit('submit', allowMultiple ? paths.value : paths.value[0]!);
}
</script>
