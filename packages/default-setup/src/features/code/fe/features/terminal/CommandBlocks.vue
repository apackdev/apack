<template>
  <div class="flex max-w-[calc(100%-16px)] flex-col items-end gap-1">
    <div class="rounded-lg border border-line-strong bg-overlay p-px shadow-popover">
      <Button size="sm" variant="ghost" :aria-expanded="isOpen" @click="isOpen = !isOpen">Commands ({{ commands.length }})</Button>
    </div>
    <ul
      v-if="isOpen"
      aria-label="Commands"
      class="max-h-72 w-[28rem] max-w-full overflow-y-auto rounded-lg border border-line-strong bg-overlay p-1 text-xs shadow-popover"
    >
      <li
        v-for="command in commands.toReversed()"
        :key="command.id"
        class="flex items-center gap-1 rounded-md py-0.5 pl-2 pr-1"
        :class="hasFailed(command) && 'bg-danger/10'"
      >
        <span class="min-w-0 flex-1 truncate font-mono text-fg" :title="command.command ?? undefined">
          {{ command.command ?? 'Unknown command' }}
        </span>
        <span class="shrink-0 px-1" :class="hasFailed(command) ? 'text-danger' : 'text-fg-muted'">{{ outcomeOf(command) }}</span>
        <IconButton size="sm" :icon="Copy" label="Copy output" :disabled="command.outputLine === null" @click="emit('copy', command)" />
        <IconButton
          size="sm"
          :icon="RotateCw"
          label="Run again"
          :disabled="command.command === null"
          @click="emit('rerun', command.command!)"
        />
        <IconButton
          size="sm"
          :icon="folded.has(command.id) ? ChevronsUpDown : ChevronsDownUp"
          :label="folded.has(command.id) ? 'Show output' : 'Hide output'"
          :disabled="command.outputLine === null || command.endLine === null"
          @click="emit('fold', command, !folded.has(command.id))"
        />
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { ChevronsDownUp, ChevronsUpDown, Copy, RotateCw } from 'lucide-vue-next';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import type { Command } from '../../utils/terminal-pool.ts';

/** The commands that were run in a terminal, newest first: how each ended, its output, and running it again */
defineProps<{
  commands: readonly Command[];
  /** Those whose output is folded away, by id */
  folded: ReadonlySet<number>;
}>();

const emit = defineEmits<{ copy: [command: Command]; rerun: [text: string]; fold: [command: Command, folded: boolean] }>();

const isOpen = ref(false);

const exitCodeOf = ({ outcome }: Command) => (outcome.kind === 'exited' || outcome.kind === 'claimed' ? outcome.code : null);
const hasFailed = (command: Command) => (exitCodeOf(command) ?? 0) !== 0;

function outcomeOf({ outcome }: Command): string {
  if (outcome.kind === 'running') return 'Running';
  if (outcome.kind === 'exited') return `Exit code ${outcome.code}`;
  // The program said so itself, and nothing that ran it did
  if (outcome.kind === 'claimed') return outcome.code === null ? 'Finished' : `Exit code ${outcome.code} (unverified)`;
  return 'Unknown status';
}
</script>
