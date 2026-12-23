<template>
  <div class="space-y-2">
    <p class="text-xs text-neutral-500">
      Define an output schema for structured output. Example:
      <code class="px-1 py-0.5 rounded bg-neutral-800 text-neutral-400">{{ '{ "type": "object", "properties": { ... } }' }}</code>
    </p>
    <div class="relative">
      <div class="overflow-hidden border rounded-md border-neutral-700" :class="{ '!border-red-500': hasError }" style="height: 250px">
        <CodeEditor :value="text" language="json" label="Output schema" @update:value="typed" />
      </div>
      <div v-if="hasError || (value && !hasError)" class="absolute top-2 right-2 z-10">
        <span
          class="inline-flex items-center px-2 py-1 text-xs font-medium rounded"
          :class="
            hasError ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-green-500/10 text-green-400 border border-green-500/20'
          "
        >
          {{ hasError ? 'Invalid JSON' : 'Valid JSON' }}
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import CodeEditor from '../design/CodeEditor.vue';

const props = defineProps<{
  value: unknown;
}>();

const emit = defineEmits<{
  update: [value: unknown];
}>();

const format = (value: unknown): string => (value ? JSON.stringify(value, null, 2) : '');

const hasError = ref(false);
const text = ref(format(props.value));
/** What `text` says, as the caller knows it. A value that says the same leaves the text as it was typed. */
let said = format(props.value);

function typed(next: string) {
  text.value = next;
  let value: unknown;
  try {
    value = next.trim() ? JSON.parse(next) : undefined;
  } catch {
    hasError.value = true;
    return;
  }
  hasError.value = false;
  said = format(value);
  emit('update', value);
}

watch(
  () => format(props.value),
  (given) => {
    if (given === said) return;
    said = given;
    text.value = given;
    hasError.value = false;
  },
);
</script>
