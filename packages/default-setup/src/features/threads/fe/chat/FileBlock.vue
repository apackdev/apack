<template>
  <!-- A click anywhere on the block shows the file in its folder, a press of its name among them -->
  <div
    role="presentation"
    class="group relative flex w-[240px] cursor-pointer items-center gap-2.5 rounded-lg border border-line bg-sunken p-2"
    @click="show"
  >
    <div class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-raised">
      <img v-if="preview" :src="preview" alt="" class="h-full w-full object-cover" />
      <FileIcon v-else :size="20" class="text-fg-muted" aria-hidden="true" />
    </div>
    <div class="min-w-0 flex-1">
      <Button variant="link" class="text-sm">{{ file.name }}</Button>
      <p class="text-xs text-fg-subtle">{{ file.typeLabel }}</p>
    </div>
    <RemoveAttachment v-if="removable" :name="file.name" @click.stop="emit('remove')" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { File as FileIcon } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import type { FileReference } from '../../be/types.ts';
import { imageTypeOf } from './image-files.ts';
import RemoveAttachment from './RemoveAttachment.vue';

/** A file that a message names, with a small picture of it where it is one */
const props = defineProps<{ file: FileReference; removable?: boolean }>();

const emit = defineEmits<{ remove: [] }>();

const show = () => void window.electronAPI?.shell.showItemInFolder(props.file.path);

const preview = ref<string>();
onMounted(async () => {
  const type = imageTypeOf(props.file.name);
  if (!type) return;
  // One that was moved since has no picture, and is a file like any other
  const base64 = await window.electronAPI?.fileUtils.readFileBase64(props.file.path).catch(() => undefined);
  if (base64) preview.value = `data:${type};base64,${base64}`;
});
</script>
