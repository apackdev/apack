<template>
  <!-- The pieces of a file's change, one at a time: where each is, and staging it or taking it back by itself -->
  <div class="flex shrink-0 items-center gap-1 border-b border-line bg-base px-3 py-1 text-xs text-fg-muted" data-testid="diff-hunks">
    <IconButton :icon="ChevronUp" label="Previous change" size="sm" :disabled="hunks.length < 2" @click="step(-1)" />
    <IconButton :icon="ChevronDown" label="Next change" size="sm" :disabled="hunks.length < 2" @click="step(1)" />
    <Button variant="link" size="sm" :title="`Go to ${where}`" @click="emit('reveal', firstChangedLine(hunk))">
      Change {{ current + 1 }} of {{ hunks.length }} · {{ where }}
    </Button>
    <span class="flex-1" />
    <span v-if="unsaved" class="text-fg-subtle">Save the file to stage its changes one at a time</span>
    <Button v-else size="sm" data-testid="apply-hunk" :disabled="busy" @click="emit('apply', hunk)">
      {{ staged ? 'Unstage this change' : 'Stage this change' }}
    </Button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ChevronDown, ChevronUp } from 'lucide-vue-next';
import type { DiffHunk } from '@apackdev/git';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import { firstChangedLine, hunkLines } from '#features/code/fe/utils/diff-hunks.ts';

const props = defineProps<{
  hunks: readonly DiffHunk[];
  /** Whether these are the pieces of what is staged, which are taken back rather than staged */
  staged: boolean;
  /** Whether the tab holds edits that are not saved: the pieces are of the file as it was saved */
  unsaved: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{ reveal: [line: number]; apply: [hunk: DiffHunk] }>();

const current = ref(0);
// A piece staged leaves fewer: the one that took its place is shown, or the last when it was the last
watch(
  () => props.hunks.length,
  (count) => {
    current.value = Math.min(current.value, Math.max(0, count - 1));
  },
);

const hunk = computed(() => props.hunks[current.value]!);
const where = computed(() => hunkLines(hunk.value));

function step(by: number) {
  current.value = (current.value + by + props.hunks.length) % props.hunks.length;
  emit('reveal', firstChangedLine(hunk.value));
}
</script>
