<template>
  <div class="flex flex-col gap-4">
    <TransferPanel kind="import" label="Import pages" :help="IMPORT_HELP" :run="({ path }) => importFrom(run, path)" />
    <TransferPanel kind="export" label="Export every page" :help="EXPORT_HELP" :run="({ path }) => exportInto(run, path)" />
  </div>
</template>

<script setup lang="ts">
// The part of the settings that brings pages in and writes them all out
import TransferPanel from '@apackdev/ui/components/TransferPanel';
import { useFeature } from '#generated/fe.ts';
import { EXPORT_HELP, exportInto, IMPORT_HELP, importFrom } from './transfers.ts';

const { run } = useFeature('pages');
</script>
