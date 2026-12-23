<template>
  <div role="status" class="flex shrink-0 items-center gap-2 border-b border-line bg-raised px-3 py-1 text-sm text-fg-muted">
    <RunState :status="run.status" />
    <span class="min-w-0 flex-1 truncate">
      {{ STATUS_WORDS[run.status] }}
      <span class="text-xs text-fg-subtle">{{ [startedOn, formatDateTime(run.startedAt)].filter(Boolean).join(' · ') }}</span>
      <span v-if="run.error" class="text-danger">{{ ' ' }}{{ run.error }}</span>
    </span>
    <Button size="sm" variant="ghost" @click="emit('open')">Open this run</Button>
    <IconButton :icon="X" label="Hide this run" size="sm" @click="emit('close')" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { RunTree } from '@apackdev/sdk/services';
import Button from '@apackdev/ui/design/Button';
import IconButton from '@apackdev/ui/design/IconButton';
import { formatDateTime } from '@apackdev/ui/format';
import { X } from 'lucide-vue-next';
import { eventInWords } from '../../model/catalog.ts';
import { STATUS_WORDS } from '../../model/run-tree.ts';
import RunState from '../RunState.vue';
import { useEditor } from './use-editor.ts';

/** Which run the cards show, and how it goes */
const props = defineProps<{ run: RunTree }>();
const emit = defineEmits<{ open: []; close: [] }>();

const { catalog } = useEditor();
const startedOn = computed(() => props.run.kind === 'flow' && props.run.event && eventInWords(catalog.value, props.run.event.name));
</script>
