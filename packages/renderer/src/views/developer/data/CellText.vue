<template>
  <span v-if="cell.kind === 'null' || cell.text === ''" class="italic text-fg-subtle">{{ cell.text || 'empty text' }}</span>
  <!-- Not in the Tab order: the row is, and the same link is in its details -->
  <button
    v-else-if="cell.kind === 'row'"
    type="button"
    tabindex="-1"
    class="text-accent hover:underline"
    :title="`Open ${cell.text}`"
    @click.stop="emit('follow', cell.text)"
  >
    {{ cell.text }}
  </button>
  <time
    v-else-if="cell.kind === 'time'"
    class="tabular-nums"
    :datetime="moment.toISOString()"
    :title="`${moment.toISOString()} (${cell.text})`"
  >
    {{ formatDateTime(moment) }}
  </time>
  <span v-else :class="KINDS[cell.kind]" :title="cell.text">{{ cell.text }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Cell } from '@apackdev/host/fe';
import { formatDateTime } from '@apackdev/ui/format';

const props = defineProps<{ cell: Cell }>();
const emit = defineEmits<{ /** The row whose id this is was pressed */ follow: [id: string] }>();

const KINDS = {
  text: '',
  number: 'tabular-nums',
  boolean: '',
  list: 'font-mono text-xs text-fg-muted',
  object: 'font-mono text-xs text-fg-muted',
};

const moment = computed(() => new Date(Number(props.cell.text)));
</script>
