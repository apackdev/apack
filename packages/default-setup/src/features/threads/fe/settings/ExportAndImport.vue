<template>
  <div class="flex flex-col gap-4">
    <TransferPanel
      kind="export"
      label="Export threads"
      help="Writes every thread that isn't archived to a folder, with all that was said in it."
      :run="exportTo"
    />
    <TransferPanel kind="import" label="Import threads" help="Takes in the threads of a folder they were exported to." :run="importFrom" />
  </div>
</template>

<script setup lang="ts">
import TransferPanel, { type TransferResult } from '@apackdev/ui/components/TransferPanel';
import { formatCount } from '@apackdev/ui/format';
import { useFeature } from '#generated/fe.ts';

/** Takes the threads out of the app, and in again */
const { run } = useFeature('threads');

async function exportTo({ path: directory }: { path: string }): Promise<TransferResult> {
  const outcome = await run.export({ directory });
  if (!outcome.ok) return { failed: outcome.failure.message };
  return { done: `Exported ${formatCount(outcome.value.threadCount, 'thread')}`, path: outcome.value.filePath };
}

async function importFrom({ path: directory }: { path: string }): Promise<TransferResult> {
  const outcome = await run.import({ directory });
  if (!outcome.ok) return { failed: outcome.failure.message };
  return { done: `Imported ${formatCount(outcome.value.count, 'thread')}`, problems: outcome.value.errors };
}
</script>
