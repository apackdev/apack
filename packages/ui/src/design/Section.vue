<template>
  <section class="min-w-0" :aria-labelledby="title && id">
    <div v-if="title || $slots.actions" class="flex min-w-0 items-center gap-2">
      <h3 v-if="title" :id="id" class="min-w-0 text-sm font-semibold" :class="danger ? 'text-danger' : 'text-fg'">
        <Highlight :text="title" :query="query" />
      </h3>
      <div v-if="$slots.actions" class="ml-auto flex shrink-0 items-center gap-1"><slot name="actions" /></div>
    </div>
    <p v-if="help" class="mt-0.5 max-w-prose text-xs text-fg-subtle"><Highlight :text="help" :query="query" /></p>
    <div class="min-w-0" :class="[(title || help || $slots.actions) && 'mt-2', frame]"><slot /></div>
  </section>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import Highlight from './Highlight.vue';

const props = withDefaults(
  defineProps<{
    title?: string;
    /** A line under the title that says what it is for */
    help?: string;
    /** How its content is framed: `padded`, `lined` for rows with a line between them (each its own padding), or not at all, one thing under another */
    frame?: 'padded' | 'lined' | 'none';
    /** What is done in it can't be undone */
    danger?: boolean;
    /** What was searched for, marked in its title and its help */
    query?: string;
  }>(),
  { frame: 'padded', title: undefined, help: undefined, query: undefined },
);

defineSlots<{ default?(): unknown; /** Beside the title: what can be done to all of it */ actions?(): unknown }>();

const id = useId();
const frame = computed(() => {
  if (props.frame === 'none') return 'flex flex-col gap-4';
  const border = props.danger ? 'rounded-lg border border-danger/30' : 'rounded-lg border border-line';
  return props.frame === 'lined' ? [border, 'divide-y divide-line'] : [border, 'p-4'];
});
</script>
