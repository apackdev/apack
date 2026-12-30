<template>
  <div class="pt-1">
    <!-- Answered: how each was left -->
    <p v-if="disabled" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-subtle">
      <span v-for="(value, id) in answered" :key="id"
        >{{ labelOf(String(id)) }}: <span :class="value ? 'text-success' : 'text-fg-muted'">{{ value ? 'On' : 'Off' }}</span></span
      >
    </p>
    <div v-else class="space-y-2">
      <Switch v-for="toggle in toggles" :key="toggle.id" v-model="values[toggle.id]" :label="toggle.label" :hint="toggle.description" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue';
import Switch from '@apackdev/ui/design/Switch';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { useBlockDraft } from '../input/parts/block-draft.ts';

const props = defineProps<{
  blockId: string;
  toggles: { id: string; label: string; description?: string; default?: boolean }[];
  disabled?: boolean;
  response?: BlockResponse | null;
}>();

const asGiven = () => Object.fromEntries(props.toggles.map((toggle) => [toggle.id, toggle.default ?? false]));
const values = useBlockDraft<Record<string, boolean>>(props.blockId, 'values', asGiven());
watch(
  () => props.toggles,
  () => (values.value = { ...asGiven(), ...values.value }),
);

const answered = computed(() => {
  const { response } = props;
  return response && typeof response === 'object' && 'toggles' in response ? response.toggles : undefined;
});

const labelOf = (id: string) => props.toggles.find((toggle) => toggle.id === id)?.label ?? id;

/** Read by the block that submits, whose answer carries them along */
defineExpose({ values });
</script>
