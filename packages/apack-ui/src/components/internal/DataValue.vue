<template>
  <details v-if="entries" :open="open" class="min-w-0 font-mono text-xs">
    <summary class="w-fit cursor-default select-none rounded pr-1 text-fg-muted marker:text-fg-subtle hover:text-fg">
      {{ Array.isArray(value) ? 'Array' : 'Object' }} <span class="text-fg-subtle">({{ entries.length }})</span>
    </summary>
    <div v-for="[key, item] in entries" :key="key" class="flex items-baseline gap-1.5 py-0.5 pl-4">
      <span class="shrink-0" :class="Array.isArray(value) ? 'text-fg-subtle' : 'text-[rgb(var(--syntax-variable))]'">{{ key }}</span>
      <DataValue :value="item" />
    </div>
  </details>
  <span v-else class="min-w-0 whitespace-pre-wrap break-words font-mono text-xs" :class="COLORS[typeof value] ?? 'text-fg-subtle'">{{
    typeof value === 'string' ? `"${value}"` : String(value)
  }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

defineOptions({ name: 'DataValue' });

/** A value, and all that is in it, each branch of which can be closed */
const props = withDefaults(defineProps<{ value: unknown; open?: boolean }>(), { open: true });

const entries = computed(() => {
  if (typeof props.value !== 'object' || props.value === null) return undefined;
  return Object.entries(props.value);
});

const COLORS: Partial<Record<string, string>> = {
  string: 'text-[rgb(var(--syntax-string))]',
  number: 'text-[rgb(var(--syntax-number))]',
  boolean: 'text-[rgb(var(--syntax-keyword))]',
};
</script>
