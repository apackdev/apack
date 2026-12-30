<template>
  <div v-if="tab" class="flex min-h-7 shrink-0 items-center justify-between gap-4 border-t border-line bg-base px-4 py-1 text-xs">
    <div class="flex min-w-0 items-center gap-4">
      <span class="flex min-w-0 items-center gap-2 text-fg-muted">
        <component :is="iconOfTab(tab)" :size="12" class="shrink-0" aria-hidden="true" />
        <span class="truncate">{{ labelOf(tab) }}</span>
      </span>
      <span v-if="tab.isBehind" class="shrink-0 text-warning">Changed on disk</span>
      <span v-else-if="tab.isUnsaved" class="shrink-0 text-info">Unsaved changes</span>
      <span v-if="isRefreshed" role="status" class="shrink-0 text-success">Reloaded from disk</span>
      <span v-if="failure" role="alert" class="truncate text-danger" :title="failure">{{ failure }}</span>
    </div>
    <div class="flex shrink-0 items-center gap-2">
      <Button v-if="tab.isBehind" size="sm" @click="send({ type: 'TAKE_FROM_DISK', id: tab.id })">Reload from disk</Button>
      <Button v-if="tab.isUnsaved" size="sm" variant="solid" tone="accent" @click="send({ type: 'SAVE_TAB', id: tab.id })">
        {{ tab.isBehind ? 'Overwrite' : 'Save' }}
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from '@apackdev/ui/design/Button';
import { useState } from '#generated/fe.ts';
import { labelOf } from '../tabs/tabs.ts';
import { iconOfTab } from '../utils/file-icons.ts';

const { state: code, send, child } = useState('code');
const tab = computed(() => code.value.data.tabs.tabs.find(({ id }) => id === code.value.data.tabs.active));
const id = computed(() => tab.value?.id ?? '');
const { state: file } = useState(() => child('file', id.value));
const { state: diff } = useState(() => child('diff', id.value));

const isRefreshed = computed(() => Boolean(file.value?.armed.refreshed || diff.value?.armed.refreshed));

/** Why what is shown may not be what is there now. Where nothing is shown, the tab itself says why */
const failure = computed(() => {
  const { kind, text, failure } = file.value?.data ?? {};
  return kind || text ? failure : diff.value?.data.diff && diff.value.data.failure;
});
</script>
