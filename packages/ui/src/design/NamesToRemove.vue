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
import { useTemplateRef, watch } from 'vue';
import { X } from 'lucide-vue-next';
import IconButton from './IconButton.vue';

/** Names that something else puts there, for a person to take away again: each on a line of its own, since it can be a path */
const props = defineProps<{ label: string; names: readonly string[] }>();
const emit = defineEmits<{ remove: [name: string] }>();

const list = useTemplateRef<HTMLElement>('list');
const none = useTemplateRef<HTMLElement>('none');

/** The name whose button was pressed last, and where it was */
let pressed: { name: string; index: number } | undefined;

function remove(name: string) {
  pressed = { name, index: props.names.indexOf(name) };
  emit('remove', name);
}

// The button goes with its name, and the keyboard with it: the next takes its place, or the one before it
watch(
  () => props.names,
  (names) => {
    if (!pressed || names.includes(pressed.name)) return;
    const { index } = pressed;
    pressed = undefined;
    if (document.activeElement !== document.body) return;
    const buttons = list.value?.querySelectorAll('button');
    (buttons?.[Math.min(index, buttons.length - 1)] ?? none.value)?.focus();
  },
  { flush: 'post' },
);
</script>
