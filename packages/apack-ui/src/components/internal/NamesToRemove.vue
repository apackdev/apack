<template>
  <ul v-if="names.length > 0" ref="list" :aria-label="label" class="flex min-w-0 flex-col rounded-md border border-line-strong bg-raised">
    <li v-for="name in names" :key="name" class="flex min-w-0 items-center gap-2 border-t border-line pl-2 pr-0.5 first:border-t-0">
      <span class="min-w-0 flex-1 truncate py-1 text-sm text-fg" :title="name">{{ name }}</span>
      <IconButton size="sm" :icon="X" :label="`Remove ${name}`" @click="remove(name)" />
    </li>
  </ul>
  <p v-else ref="none" tabindex="-1" class="text-sm text-fg-subtle outline-none">None</p>
</template>

<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue';
import { X } from 'lucide-vue-next';
import IconButton from '../../design/IconButton.vue';

/** Names that something else puts there, for a person to take away again: each on a line of its own, since it can be a path */
const props = defineProps<{ label: string; names: readonly string[] }>();
const emit = defineEmits<{ change: [names: string[]] }>();

const list = useTemplateRef<HTMLElement>('list');
const none = useTemplateRef<HTMLElement>('none');

async function remove(name: string) {
  const index = props.names.indexOf(name);
  emit(
    'change',
    props.names.filter((other) => other !== name),
  );
  // The button that was pressed goes with its name: the next takes its place, or the one before it
  await nextTick();
  const buttons = list.value?.querySelectorAll('button');
  (buttons?.[Math.min(index, buttons.length - 1)] ?? none.value)?.focus();
}
</script>
