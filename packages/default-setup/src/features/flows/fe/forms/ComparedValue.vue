<template>
  <div class="flex min-w-0 items-start gap-1">
    <PathField
      v-if="isPath"
      class="min-w-0 flex-1"
      label="Compared with"
      hide-label
      size="sm"
      :model-value="String(value)"
      @update:model-value="emit('change', $event)"
    />
    <Select
      v-else-if="choices"
      class="min-w-0 flex-1"
      label="Compared with"
      hide-label
      size="sm"
      :options="choices"
      :model-value="value"
      @update:model-value="emit('change', $event)"
    />
    <TextField
      v-else
      class="min-w-0 flex-1"
      label="Compared with"
      hide-label
      size="sm"
      placeholder="A word or a number"
      :model-value="asText(value)"
      @update:model-value="emit('change', $event)"
    />
    <IconButton v-if="isPath" :icon="X" label="Say here what it is compared with" size="sm" @click="emit('change', undefined)" />
    <Picker v-else label="Compare it with something from before" :options="pathOptions(paths)" @pick="emit('change', $event)">
      <IconButton :icon="Braces" label="Compare it with something from before" size="sm" />
    </Picker>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ParamSchema } from '@apackdev/sdk/define';
import { inWords } from '@apackdev/sdk/utils/pure';
import IconButton from '@apackdev/ui/design/IconButton';
import Picker from '@apackdev/ui/design/Picker';
import Select, { type SelectOption } from '@apackdev/ui/design/Select';
import TextField from '@apackdev/ui/design/TextField';
import { Braces, X } from 'lucide-vue-next';
import { asText, pathIn } from '../../model/values.ts';
import { useEditor } from '../editor/use-editor.ts';
import { pathOptions } from './path-options.ts';
import PathField from './PathField.vue';

/** What a value is compared with: one of those it can be, a word, or something else from before */
const props = defineProps<{ value: unknown; schema?: ParamSchema }>();
const emit = defineEmits<{ change: [value: unknown] }>();

const { paths } = useEditor();
const isPath = computed(() => pathIn(props.value) !== undefined);

const choices = computed((): SelectOption<unknown>[] | undefined => {
  const { enum: values, type, 'x-labels': labels } = props.schema ?? {};
  if (type === 'boolean')
    return [
      { value: true, label: 'Yes' },
      { value: false, label: 'No' },
    ];
  const named = labels as Record<string, string> | undefined;
  return values?.map((value) => ({ value, label: named?.[String(value)] ?? inWords(String(value)) }));
});
</script>
