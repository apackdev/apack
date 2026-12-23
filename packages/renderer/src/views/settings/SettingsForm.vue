<template>
  <SchemaForm
    v-if="definition"
    variant="cards"
    :schema="definition.schema"
    :layout="definition.layout"
    :defaults="definition.defaults"
    :model-value="stored"
    :save="(path, value) => besideField(set({ path, value: tidy ? tidy(path, value) : value }))"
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
    <template #empty><EmptyState :icon="SlidersHorizontal" title="There is nothing to set here" /></template>
  </SchemaForm>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { SlidersHorizontal } from 'lucide-vue-next';
import { untypedUseSettings } from '@apackdev/sdk/fe';
import { settingsTargetPath, type SettingsWriteResult } from '@apackdev/sdk/types';
import SchemaForm from '@apackdev/ui/components/SchemaForm';
import EmptyState from '@apackdev/ui/design/EmptyState';
import { useWindowSettingsSnapshot } from '@/runtime/settings';
import ContributionBoundary from '@/views/layout/ContributionBoundary.vue';
import { declarationOf, ownerOf, useSettingsComponents, type DrawnSettings } from '@/views/settings/forms';

/** The settings of one owner, drawn from what it declares of them. Each is saved as it is changed */
const props = defineProps<
  DrawnSettings & {
    /** Only what a search finds of them */
    query?: string;
    /** Puts a value in order before it is stored */
    tidy?: (path: readonly string[], value: unknown) => unknown;
  }
>();

const snapshot = useWindowSettingsSnapshot();
const definition = computed(() => declarationOf(snapshot.value?.catalog, props));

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
