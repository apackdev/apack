<template>
  <Dialog
    :open="open"
    :title="title"
    :description="description"
    size="lg"
    :action="action"
    @update:open="emit('update:open', $event)"
    @submit="take"
  >
    <div class="h-[50vh] overflow-hidden rounded-md border border-line-strong bg-surface">
      <CodeEditor v-model:value="text" language="json" :label="title" :on-save="take" />
    </div>
    <p v-if="problem" role="alert" class="mt-2 text-sm text-danger">{{ problem }}</p>
  </Dialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import Dialog from '@apackdev/ui/design/Dialog';

/** Edits a value as the JSON it is, for what no form can ask for */
const props = defineProps<{
  open: boolean;
  title: string;
  description?: string;
  value: unknown;
  /** The verb on its button */
  action: string;
  /** What is wrong with a value, in words, or nothing where it can be taken */
  problemWith?: (value: unknown) => string | undefined;
}>();
const emit = defineEmits<{ 'update:open': [open: boolean]; 'take': [value: unknown] }>();

const text = ref('');
const problem = ref<string>();
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    text.value = JSON.stringify(props.value ?? {}, null, 2);
    problem.value = undefined;
  },
  { immediate: true },
);

function take() {
  let value: unknown;
  try {
    value = JSON.parse(text.value);
  } catch (error) {
    problem.value = `This can't be read as JSON: ${errorMessage(error)}`;
    return;
  }
  problem.value = props.problemWith?.(value);
  if (problem.value) return;
  emit('take', value);
  emit('update:open', false);
}
</script>
