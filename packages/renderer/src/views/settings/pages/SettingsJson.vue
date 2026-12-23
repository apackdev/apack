<template>
  <SettingsPage v-bind="$props" fill>
    <template #actions>
      <SaveStatus v-bind="said" class="mr-2 min-w-0 truncate" :title="said.problems.join('; ')" />
      <Button :disabled="!isDirty" @click="show">Discard changes</Button>
      <Button variant="solid" tone="accent" :disabled="!canSave" :loading="isSaving" @click="save">Save</Button>
    </template>
    <div class="min-h-0 flex-1 overflow-hidden rounded-lg border border-line">
      <CodeEditor ref="codeEditor" :value="text" language="json" label="Settings JSON" @update:value="write" @save="save" />
    </div>
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, toRaw, useTemplateRef, watch } from 'vue';
import { settingsProblems } from '@apackdev/host/fe';
import type { SettingsSaveStatus } from '@apackdev/sdk/fe';
import type { SettingsWriteCondition } from '@apackdev/sdk/types';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import { loadMonaco } from '@apackdev/ui/monaco/load';
import { useWindowSettingsSnapshot, windowSettings } from '@/runtime/settings';
import SaveStatus from '@/views/settings/SaveStatus.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import { registerSettingsEditorSchemas, type JsonDefaults } from '@/views/settings/schema';

defineProps<PageHeading>();

const snapshot = useWindowSettingsSnapshot();
const catalog = computed(() => snapshot.value && toRaw(snapshot.value.catalog));

const text = ref('');
/** The text as it was shown, and what it stands for, which a save is made over */
const shown = ref('');
let condition: SettingsWriteCondition | undefined;
const isDirty = computed(() => text.value !== shown.value);

const problems = ref<readonly string[]>([]);
const isSaving = ref(false);
const isSaved = ref(false);
const said = computed((): SettingsSaveStatus => {
  if (problems.value.length) return { status: 'refused', problems: problems.value };
  return { status: isSaved.value ? 'saved' : 'idle', problems: [] };
});
const canSave = computed(() => snapshot.value?.status === 'ready' && isDirty.value && problems.value.length === 0);

let saying: ReturnType<typeof setTimeout> | undefined;
let isGone = false;
onScopeDispose(() => {
  isGone = true;
  clearTimeout(saying);
});

/** Shows the settings as they are, without what was written */
function show() {
  if (!snapshot.value) return;
  const { runId, values } = snapshot.value;
  condition = { runId, expected: { exists: true, value: structuredClone(toRaw(values)) } };
  text.value = shown.value = JSON.stringify(values, null, 2);
  problems.value = [];
}
watch(
  () => snapshot.value?.values,
  () => {
    if (!isDirty.value) show();
  },
  { immediate: true },
);

function write(next: string) {
  text.value = next;
  problems.value = problemsIn(next);
}

/**
 * Whether a text is settings at all. What a declaration doesn't allow is marked where it is typed, by Monaco from the
 * same schemas, and refused by the host, whose refusal is shown here.
 */
function problemsIn(draft: string): string[] {
  try {
    return settingsProblems(JSON.parse(draft));
  } catch (error) {
    return [errorMessage(error)];
  }
}

async function save() {
  if (!canSave.value || isSaving.value || !condition) return;
  isSaving.value = true;
  const outcome = await windowSettings.replaceAll(JSON.parse(text.value), condition);
  if (isGone) return;
  isSaving.value = false;
  if (outcome.status === 'refused') {
    problems.value = outcome.problems;
    return;
  }
  show();
  isSaved.value = true;
  clearTimeout(saying);
  saying = setTimeout(() => (isSaved.value = false), 2000);
}

// The declared settings are what the text is checked against as it is typed, and what is suggested in it
const codeEditor = useTemplateRef('codeEditor');
const model = computed(() => codeEditor.value?.editor?.getModel());
const jsonDefaults = shallowRef<JsonDefaults>();
watch(model, async () => {
  jsonDefaults.value = (await loadMonaco()).json.jsonDefaults;
});
const catalogVersion = computed(() => snapshot.value && `${snapshot.value.runId}/${snapshot.value.catalog.revision}`);
watch([model, jsonDefaults, catalogVersion], (_now, _before, onCleanup) => {
  if (!model.value || !jsonDefaults.value || !catalog.value) return;
  onCleanup(registerSettingsEditorSchemas(jsonDefaults.value, catalog.value, model.value.uri.toString()));
});
watch(catalogVersion, () => {
  if (isDirty.value) problems.value = problemsIn(text.value);
});
</script>
