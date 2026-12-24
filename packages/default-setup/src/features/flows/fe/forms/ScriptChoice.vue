<template>
  <div class="flex flex-col gap-1.5">
    <Select
      searchable
      :label="kind === 'action' ? 'Action' : 'Prompt'"
      :hint="chosen?.description"
      :placeholder="`Choose ${kind === 'action' ? 'an action' : 'a prompt'}…`"
      :options="options"
      :model-value="modelValue ?? (none ? '' : undefined)"
      @update:model-value="emit('update:modelValue', $event || undefined)"
    />
    <div class="flex gap-1">
      <Button v-if="chosen" size="sm" variant="ghost" :icon="Pencil" @click="edit(chosen.id)">
        Edit {{ kind === 'action' ? 'the action' : 'the prompt' }}
      </Button>
      <Button size="sm" variant="ghost" :icon="Plus" @click="make">New {{ kind }}</Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { notify, untypedOpenSurface } from '@apackdev/sdk/fe';
import Button from '@apackdev/ui/design/Button';
import Select, { type SelectItems } from '@apackdev/ui/design/Select';
import { Pencil, Plus } from 'lucide-vue-next';
import { useFeature } from '#generated/fe.ts';
import { ref } from '#generated/ref.ts';
import type { CatalogScript } from '../../model/catalog.ts';

/** Which action or prompt a step runs. One can be changed, or made, from here */
const props = defineProps<{
  kind: 'action' | 'prompt';
  scripts: readonly CatalogScript[];
  modelValue: string | undefined;
  /** What it is called to choose none of them, where that can be done */
  none?: string;
}>();
const emit = defineEmits<{ 'update:modelValue': [id: string | undefined] }>();

const chosen = computed(() => props.scripts.find(({ id }) => id === props.modelValue));

const options = computed((): SelectItems<string> => [
  ...(props.none ? [{ value: '', label: props.none }] : []),
  ...[...Map.groupBy(props.scripts, ({ category }) => category)]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .flatMap(([heading, scripts]) => [{ heading }, ...scripts.map(({ id, label, description }) => ({ value: id, label, description }))]),
]);

// By name: no feature's types hold another's places
const edit = (id: string) => untypedOpenSurface(ref('scripts'), { type: 'PAGE.GO', name: 'Script', params: { id } });

const { run } = useFeature('scripts');
async function make() {
  const made = await run.add({ kind: props.kind, label: `New ${props.kind}` });
  if (!made.ok) return notify({ kind: 'error', title: 'It could not be made', text: made.failure.message });
  emit('update:modelValue', made.value);
  edit(made.value);
}
</script>
