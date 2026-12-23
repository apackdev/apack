<template>
  <th
    class="px-6 py-2 cursor-pointer hover:text-neutral-300"
    :aria-sort="active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none'"
    @click="$emit('click')"
  >
    <!-- A click anywhere on the header sorts by its column, as pressing its name does -->
    <button type="button" class="flex items-center gap-2 whitespace-nowrap" @click.stop="$emit('click')">
      <slot />
      <ArrowUp v-if="active && sortDirection === 'asc'" class="w-3 h-3" />
      <ArrowDown v-else-if="active && sortDirection === 'desc'" class="w-3 h-3" />
      <ArrowUpDown v-else class="w-3 h-3 opacity-50" />
    </button>
  </th>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-vue-next';

const props = defineProps<{
  column: string;
  sortBy: string;
  sortDirection: string;
}>();

defineEmits<{
  click: [];
}>();

const active = computed(() => props.column === props.sortBy);
</script>
