<template>
  <TextField
    ref="field"
    v-model="folder"
    :label="label"
    :error="error"
    placeholder="The whole path of a folder"
    autocomplete="off"
    spellcheck="false"
  >
    <template v-if="selectDirectory" #after>
      <IconButton :icon="FolderOpen" :label="`${label}: choose a folder…`" size="sm" class="mr-0.5" @click="browse" />
    </template>
  </TextField>
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';
import TextField from '@apackdev/ui/design/TextField';

/** The path of a folder, typed or chosen in the system's own dialog */
defineProps<{ label: string; error?: string }>();
const emit = defineEmits<{ /** It was chosen, so it is whole */ choose: [] }>();
const folder = defineModel<string>({ required: true });

const field = useTemplateRef('field');
defineExpose({ focus: () => field.value?.focus() });

const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;

async function browse() {
  const chosen = await selectDirectory?.();
  if (!chosen) return;
  folder.value = chosen;
  emit('choose');
}
</script>
