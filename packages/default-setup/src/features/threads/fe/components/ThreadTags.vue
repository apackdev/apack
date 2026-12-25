<template>
  <span v-if="tags.length > 0" class="flex min-w-0 items-center gap-1 overflow-hidden">
    <Badge v-for="tag in tags.slice(0, SHOWN)" :key="tag" :color="colorOf(tag)" :title="tag" class="min-w-0 max-w-24 !shrink">{{
      tag
    }}</Badge>
    <span v-if="tags.length > SHOWN" class="shrink-0 text-xs text-fg-subtle" :title="tags.slice(SHOWN).join(', ')">
      +{{ tags.length - SHOWN }}
    </span>
  </span>
</template>

<script setup lang="ts">
import Badge from '@apackdev/ui/design/Badge';
import type { ThreadTagOption } from '../../be/types.ts';

/** The first tags of a thread, and how many more it has */
const props = defineProps<{
  tags: readonly string[];
  /** The tags of the settings, which say their colours */
  known?: readonly ThreadTagOption[];
}>();

const SHOWN = 3;

const colorOf = (tag: string) => props.known?.find(({ name }) => name === tag)?.color;
</script>
