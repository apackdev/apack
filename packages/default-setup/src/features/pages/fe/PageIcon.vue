<template>
  <span class="inline-flex shrink-0 items-center justify-center" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true">
    <span v-if="page.icon" class="leading-none" :style="{ fontSize: `${size - 1}px` }">{{ page.icon }}</span>
    <component :is="iconOf(page)" v-else :size="size" class="text-fg-subtle" />
  </span>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import { Circle, CircleCheck, FileText, HardDrive, ListChecks, SquareSlash } from 'lucide-vue-next';
import { isTask, type PageEntry } from '../tree.ts';

type Shown = Partial<Pick<PageEntry, 'icon' | 'type' | 'completed' | 'path'>>;

withDefaults(defineProps<{ page: Shown; size?: number }>(), { size: 14 });

/** What stands for a page that has no emoji: what kind of page it is */
function iconOf(page: Shown): Component {
  if (page.path !== undefined) return HardDrive;
  if (page.type === 'tasklist') return ListChecks;
  if (page.type === 'command') return SquareSlash;
  if (!isTask(page)) return FileText;
  return page.completed ? CircleCheck : Circle;
}
</script>
