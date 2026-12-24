<template>
  <FieldFrame v-bind="frame">
    <div class="flex min-w-0 items-center gap-1">
      <Select
        v-bind="control"
        class="min-w-0 flex-1"
        :label="label"
        hide-label
        :error="error"
        :model-value="modelValue"
        :options="options"
        :placeholder="placeholder"
        :searchable="options.length > SEARCHED_FROM"
        @update:model-value="emit('update:modelValue', $event)"
      />
      <IconButton v-if="selectDirectory" :icon="FolderOpen" label="Choose another folder…" :disabled="disabled" @click="browse" />
    </div>
  </FieldFrame>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { FolderOpen } from 'lucide-vue-next';
import { useAppSettings } from '@apackdev/sdk/fe';
import IconButton from './IconButton.vue';
import FieldFrame from './internal/FieldFrame.vue';
import { useField, type FieldProps } from './internal/use-field.ts';
import Select, { type SelectItems } from './Select.vue';

/** From how many rows on they are too many to find one at a glance */
const SEARCHED_FROM = 12;

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<
    FieldProps & {
      /** The path of the folder */
      modelValue: string | null | undefined;
      /** Offers no folder at all, called this: `Use last opened directory` */
      noneLabel?: string;
      placeholder?: string;
    }
  >(),
  { placeholder: 'Choose a folder' },
);
const emit = defineEmits<{ 'update:modelValue': [path: string | null] }>();

const { frame, control } = useField(props);
const settings = useAppSettings();

// Only a window of the app can ask for one: a page in a browser has no such dialog
const selectDirectory = window.electronAPI?.fileUtils.selectDirectory;

const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** The folders of the user's projects, and the one that is chosen when it is none of those */
const options = computed((): SelectItems<string | null> => {
  const option = (path: string) => ({ value: path, label: nameOf(path), description: path });
  const projects = (settings.value?.projects ?? []).filter(({ directories }) => directories.length > 0);
  const { modelValue, noneLabel } = props;
  const isElsewhere = Boolean(modelValue) && !projects.some(({ directories }) => directories.includes(modelValue!));
  return [
    ...(noneLabel ? [{ value: null, label: noneLabel }] : []),
    ...(isElsewhere ? [option(modelValue!)] : []),
    ...projects.flatMap(({ name, directories }) => [{ heading: name || 'Unnamed project' }, ...directories.map(option)]),
  ];
});

async function browse() {
  const path = await selectDirectory?.();
  if (path) emit('update:modelValue', path);
}
</script>
