<template>
  <div class="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs tabular-nums text-fg-muted">
    <span>{{ words }}</span>
    <template v-if="total > size">
      <IconButton
        :icon="ChevronLeft"
        label="Previous rows"
        size="sm"
        :disabled="from === 0"
        @click="emit('go', Math.max(from - size, 0))"
      />
      <IconButton :icon="ChevronRight" label="Next rows" size="sm" :disabled="from + size >= total" @click="emit('go', from + size)" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ChevronLeft, ChevronRight } from 'lucide-vue-next';
import IconButton from '@apackdev/ui/design/IconButton';
import { formatCount } from '@apackdev/ui/format';

const props = defineProps<{
  /** How many are left out before the first one shown */
  from: number;
  /** How many are shown at a time */
  size: number;
  total: number;
}>();
const emit = defineEmits<{ go: [from: number] }>();

const words = computed(() => {
  const { from, size, total } = props;
  if (total <= size) return formatCount(total, 'row');
  return `${formatCount(from + 1)}–${formatCount(Math.min(from + size, total))} of ${formatCount(total)}`;
});
</script>
