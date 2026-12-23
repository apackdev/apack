<template>
  <SchemaForm
    v-if="definition"
    variant="cards"
    :schema="schema"
    :layout="fields ? undefined : definition.layout"
    :defaults="definition.defaults"
    :model-value="stored"
    :save="(path, value) => besideField(set({ path, value }))"
    :reset="(path) => besideField(reset(path))"
    :query="query"
  >
    <template #part="{ component }">
      <ContributionBoundary
        :pack-id="owner.packId"
        :owner="owner.name"
        area="settings"
        :current="() => partOf(target, component) !== undefined"
      >
        <component :is="partOf(target, component)" />
      </ContributionBoundary>
    </template>
  </SchemaForm>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { settingsDefinition } from '@apackdev/host/fe';
import { untypedUseSettings } from '@apackdev/sdk/fe';
import { settingsTargetPath, type SettingsTarget, type SettingsWriteResult } from '@apackdev/sdk/types';
import SchemaForm from '@apackdev/ui/components/SchemaForm';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import ContributionBoundary from '@/views/layout/ContributionBoundary.vue';
import { ownerOf, useSettingsComponents } from '@/views/settings/forms';

/** The settings of one owner, drawn from what it declares of them. Each is saved as it is changed */
const props = defineProps<{
  target: SettingsTarget;
  /** Only these of them, by name */
  fields?: readonly string[];
  /** Only what a search finds of them */
  query?: string;
}>();

const snapshot = useWindowSettingsSnapshot();
const definition = computed(() => snapshot.value && settingsDefinition(snapshot.value.catalog, props.target));
const schema = computed(() => {
  const { schema } = definition.value!;
  if (!props.fields) return schema;
  const properties = schema.properties as Record<string, unknown>;
  return { ...schema, properties: Object.fromEntries(props.fields.map((name) => [name, properties[name]])) };
});

const { value: stored, set, reset } = untypedUseSettings(props.target);
const owner = computed(() => ownerOf(props.target));
const { partOf } = useSettingsComponents();

/** A refusal names the setting it is about, which is what it is shown beside */
async function besideField(write: Promise<SettingsWriteResult>): Promise<SettingsWriteResult> {
  const result = await write;
  if (result.status === 'saved') return result;
  const name = `${settingsTargetPath(props.target).join('/')} `;
  return {
    ...result,
    problems: result.problems.map((problem) => (problem.startsWith(name) ? problem.slice(problem.indexOf(': ') + 2) : problem)),
  };
}
</script>
