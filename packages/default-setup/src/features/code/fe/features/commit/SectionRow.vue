<template>
  <Tooltip :text="hint ?? title" side="right" repeats>
    <span class="flex min-w-0 flex-1 flex-col justify-center">
      <span class="flex min-w-0 items-center gap-1.5">
        <span class="truncate text-xs text-fg">{{ title }}</span>
        <slot />
      </span>
      <span v-if="about" class="truncate text-2xs text-fg-subtle">{{ about }}</span>
    </span>
  </Tooltip>
</template>

<script lang="ts">
/** The height of a row of two lines */
export const SECTION_ROW = 38;
</script>

<script setup lang="ts">
import Tooltip from '@apackdev/ui/design/Tooltip';

/** What a row of a section says: its name, and under it what else there is to know */
defineProps<{ title: string; about?: string; /** Shown over it, where that is not its name in full */ hint?: string }>();
defineSlots<{ /** After the name */ default?(): unknown }>();
</script>
