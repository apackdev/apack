<template>
  <Tooltip :text="words" repeats>
    <span role="img" class="w-3 shrink-0 text-center text-xs font-medium" :class="change.tone" :aria-label="words">{{
      change.letter
    }}</span>
  </Tooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { GitStatusFile } from '@apackdev/git';
import Tooltip from '@apackdev/ui/design/Tooltip';

/** What became of a changed file, as a letter at the end of its row */
const { status, about } = defineProps<{
  status: GitStatusFile['status'];
  /** What there is to say of it beside that: how it is in conflict */
  about?: string;
}>();

const CHANGES = {
  modified: { letter: 'M', words: 'Modified', tone: 'text-warning' },
  added: { letter: 'A', words: 'Added', tone: 'text-success' },
  deleted: { letter: 'D', words: 'Deleted', tone: 'text-danger' },
  renamed: { letter: 'R', words: 'Renamed', tone: 'text-info' },
  copied: { letter: 'C', words: 'Copied', tone: 'text-info' },
  untracked: { letter: 'U', words: 'Untracked', tone: 'text-fg-subtle' },
  typechange: { letter: 'T', words: 'Changed to another kind of file', tone: 'text-warning' },
  unmerged: { letter: 'C', words: 'In conflict', tone: 'text-danger' },
} satisfies Record<GitStatusFile['status'], { letter: string; words: string; tone: string }>;

const change = computed(() => CHANGES[status]);
const words = computed(() => (about ? `${change.value.words}: ${about}` : change.value.words));
</script>
