<template>
  <component :is="LOOKS[change].icon" :size="14" class="shrink-0" :class="LOOKS[change].tone" role="img" :aria-label="LOOKS[change].name" />
</template>

<script setup lang="ts">
import { ArrowRightLeft, FileMinus2, FilePenLine, FilePlus2 } from 'lucide-vue-next';

/** What happened to a file */
defineProps<{ change: 'added' | 'modified' | 'deleted' | 'renamed' }>();

const LOOKS = {
  added: { icon: FilePlus2, tone: 'text-success', name: 'Added' },
  modified: { icon: FilePenLine, tone: 'text-fg-subtle', name: 'Modified' },
  deleted: { icon: FileMinus2, tone: 'text-danger', name: 'Deleted' },
  renamed: { icon: ArrowRightLeft, tone: 'text-accent', name: 'Renamed' },
};
</script>
