<template>
  <SettingsPage v-bind="$props" fill>
    <template #actions>
      <SaveStatus v-bind="said" class="mr-2 min-w-0 truncate" :title="said.problems.join('; ')" />
      <Button :disabled="!written" @click="show">Discard changes</Button>
      <Button variant="solid" tone="accent" :disabled="!canSave" :loading="isSaving" @click="save">Save</Button>
    </template>
    <div class="min-h-0 flex-1 overflow-hidden rounded-lg border border-line">
      <CodeEditor ref="codeEditor" :value="text" language="json" label="Settings JSON" @update:value="write" @save="save" />
    </div>
  </SettingsPage>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, toRaw, useTemplateRef, watch } from 'vue';
import { HOST, settingsProblems } from '@apackdev/host/fe';
import { useSurfaceDraft, type SettingsSaveStatus } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import { loadMonaco } from '@apackdev/ui/monaco/load';
import { useWindowSettingsSnapshot, windowSettings } from '@/runtime/settings';
import SaveStatus from '@/views/settings/SaveStatus.vue';
import SettingsPage, { type PageHeading } from '@/views/settings/SettingsPage.vue';
import { registerSettingsEditorSchema, type JsonDefaults } from '@/views/settings/schema';

defineProps<PageHeading>();

const snapshot = useWindowSettingsSnapshot();
const catalog = computed(() => snapshot.value && toRaw(snapshot.value.catalog));

/** The settings as they are */
const current = computed(() => (snapshot.value ? JSON.stringify(snapshot.value.values, null, 2) : ''));
/** What was written over them as they were then, which a save is made over. Nothing where that is the same */
const written = useSurfaceDraft<{ text: string; over: string } | undefined>(HOST.settings, 'json', undefined);
const text = computed(() => written.value?.text ?? current.value);

const problems = ref<readonly string[]>([]);
const isSaving = ref(false);
const isSaved = ref(false);
const said = computed((): SettingsSaveStatus => {
  if (problems.value.length) return { status: 'refused', problems: problems.value };
  return { status: isSaved.value ? 'saved' : 'idle', problems: [] };
});
const canSave = computed(() => snapshot.value?.status === 'ready' && written.value !== undefined && problems.value.length === 0);

let saying: ReturnType<typeof setTimeout> | undefined;
let isGone = false;
onScopeDispose(() => {
  isGone = true;
  clearTimeout(saying);
});

/** Shows the settings as they are, without what was written */
function show() {
  written.value = undefined;
  problems.value = [];
}

function write(next: string) {
  const over = written.value?.over ?? current.value;
  written.value = next === over ? undefined : { text: next, over };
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
  const sent = written.value;
  if (!canSave.value || isSaving.value || !sent) return;
  isSaving.value = true;
  const expected = { exists: true, value: JSON.parse(sent.over) };
  const outcome = await windowSettings.replaceAll(JSON.parse(sent.text), { runId: snapshot.value!.runId, expected });
  // The draft outlasts this page, which may be left by now. What was written on it since, opened again, isn't saved
  if (outcome.status !== 'refused' && written.value?.text === sent.text) written.value = undefined;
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
  onCleanup(registerSettingsEditorSchema(jsonDefaults.value, catalog.value, model.value.uri.toString()));
});
watch(catalogVersion, () => written.value && (problems.value = problemsIn(written.value.text)), { immediate: true });
</script>
