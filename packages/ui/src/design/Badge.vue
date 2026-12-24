<template>
  <span
    class="inline-flex h-[18px] max-w-full shrink-0 items-center gap-1 rounded text-xs font-medium"
    :class="[removeLabel ? 'pl-1.5' : 'px-1.5', !color && (tag ? TAGS[tag] : TONES[tone])]"
    :style="color && tint(color)"
  >
    <component :is="icon" v-if="icon" :size="11" class="shrink-0" aria-hidden="true" />
    <span class="truncate"><slot /></span>
    <button
      v-if="removeLabel"
      type="button"
      class="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded opacity-70 hover:opacity-100"
      :aria-label="removeLabel"
      @click.stop="emit('remove')"
    >
      <X :size="11" aria-hidden="true" />
    </button>
  </span>
</template>

<script lang="ts">
/** A colour a person picked to tell things apart, by its place among those on offer: `--tag-1` to `--tag-9` */
export type TagNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
</script>

<script setup lang="ts">
import type { Component } from 'vue';
import { X } from 'lucide-vue-next';
import { tint } from './internal/tint.ts';

const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-raised text-fg-muted',
  accent: 'bg-accent/10 text-accent',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-danger/10 text-danger',
  info: 'bg-info/10 text-info',
};

const TAGS: Record<TagNumber, string> = {
  1: 'bg-tag-1/10 text-tag-1',
  2: 'bg-tag-2/10 text-tag-2',
  3: 'bg-tag-3/10 text-tag-3',
  4: 'bg-tag-4/10 text-tag-4',
  5: 'bg-tag-5/10 text-tag-5',
  6: 'bg-tag-6/10 text-tag-6',
  7: 'bg-tag-7/10 text-tag-7',
  8: 'bg-tag-8/10 text-tag-8',
  9: 'bg-tag-9/10 text-tag-9',
};

withDefaults(
  defineProps<{
    tone?: BadgeTone;
    /** In place of a tone, for a tag or a group a person gave one of the nine colours on offer */
    tag?: TagNumber;
    /** In place of a tone, for one they gave a colour of its own */
    color?: string;
    icon?: Component;
    /** With it a cross at its end takes it away, which says so: `Remove bug`, `Search everything, not only work` */
    removeLabel?: string;
  }>(),
  { tone: 'neutral' },
);

const emit = defineEmits<{ remove: [] }>();
</script>
