<template>
  <div class="relative">
    <DataValue :value="data" :open="defaultExpanded" class="pr-14" />
    <!-- Where it is drawn in a row that opens on a click, pressing these is not one -->
    <div class="absolute right-0 top-0 flex">
      <IconButton v-if="summary" :icon="Maximize2" label="Show it larger" size="sm" @click.stop="isLarge = true" />
      <CopyButton :text="() => JSON.stringify(data, null, 2) ?? 'undefined'" @click.stop />
    </div>
    <Dialog v-if="summary" v-model:open="isLarge" :title="summary" size="full">
      <div class="mb-5 rounded-md border border-line bg-sunken p-4"><DataValue :value="data" /></div>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Maximize2 } from 'lucide-vue-next';
import CopyButton from '../design/CopyButton.vue';
import Dialog from '../design/Dialog.vue';
import IconButton from '../design/IconButton.vue';
import { formatCount } from '../format.ts';
import DataValue from './internal/DataValue.vue';

/** Any value at all, written out to be read: what was recorded with an event, what a step was given */
const props = withDefaults(
  defineProps<{
    data: unknown;
    /** Whether an array or an object is open at first */
    defaultExpanded?: boolean;
  }>(),
  { defaultExpanded: true },
);

const isLarge = ref(false);

/** What there is in it to look at, where it is more than one value */
const summary = computed(() => {
  if (Array.isArray(props.data)) return `Array of ${formatCount(props.data.length, 'item')}`;
  if (typeof props.data !== 'object' || props.data === null) return undefined;
  return `Object of ${formatCount(Object.keys(props.data).length, 'property', 'properties')}`;
});
</script>
