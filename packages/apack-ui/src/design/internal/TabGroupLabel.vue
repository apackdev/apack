<template>
  <div
    :data-group="group.id"
    :draggable="isDraggable || undefined"
    class="relative flex h-8 shrink-0 items-center px-1.5"
    :class="isDragged && 'opacity-50'"
  >
    <div
      class="flex h-5 items-stretch rounded border text-xs font-medium transition-colors duration-fast"
      :class="mark === 'inside' && 'ring-2 ring-accent'"
      :style="{
        color: `rgb(var(--tag-${tag}))`,
        background: `rgb(var(--tag-${tag}) / 0.1)`,
        borderColor: group.isCollapsed ? 'transparent' : `rgb(var(--tag-${tag}) / 0.5)`,
      }"
    >
      <button
        type="button"
        :tabindex="isReached ? 0 : -1"
        :aria-expanded="!group.isCollapsed"
        :aria-label="`${group.name}, ${count} ${count === 1 ? 'tab' : 'tabs'}`"
        class="flex max-w-40 items-center gap-1 rounded-l pl-1.5 pr-1"
        @click="emit('fold')"
      >
        <Pin v-if="group.isPinned" :size="10" class="shrink-0" aria-hidden="true" />
        <span class="truncate">{{ group.name }}</span>
        <span v-if="group.isCollapsed" class="shrink-0 tabular-nums opacity-80">{{ count }}</span>
      </button>
      <!-- The keys open the menu on the name, so this is the mouse's alone -->
      <button
        type="button"
        tabindex="-1"
        aria-hidden="true"
        class="flex w-4 items-center justify-center rounded-r opacity-60 hover:opacity-100"
        @click="emit('menu')"
      >
        <MoreHorizontal :size="12" />
      </button>
    </div>
    <span v-if="mark === 'before'" class="pointer-events-none absolute inset-y-0 -left-px z-panel w-0.5 bg-accent" aria-hidden="true" />
  </div>
</template>

<script setup lang="ts">
import { MoreHorizontal, Pin } from 'lucide-vue-next';
import type { TagNumber } from '../Badge.vue';
import type { StripGroup } from './tab-rows.ts';

defineProps<{
  group: StripGroup;
  tag: TagNumber;
  count: number;
  isReached: boolean;
  isDraggable: boolean;
  isDragged: boolean;
  mark: 'before' | 'inside' | undefined;
}>();

const emit = defineEmits<{ fold: []; menu: [] }>();
</script>
