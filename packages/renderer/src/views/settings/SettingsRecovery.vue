<template>
  <main class="flex min-h-screen items-center justify-center p-8">
    <section class="flex w-full max-w-xl flex-col items-start gap-5" aria-labelledby="recovery-title">
      <h1 id="recovery-title" class="text-xl font-semibold text-fg">{{ isRepaired ? 'Settings repaired' : 'Settings need attention' }}</h1>
      <template v-if="isRepaired">
        <p class="text-sm text-fg-muted">Your settings were saved. Restart apack to start your packs.</p>
        <Button variant="solid" tone="accent" @click="restart">Restart apack</Button>
      </template>
      <template v-else>
        <p class="text-sm text-fg-muted">
          Some saved settings aren’t valid for this version of apack or its packs. Reset them to their defaults to continue.
        </p>
        <ul class="w-full divide-y divide-line rounded-lg border border-line text-sm">
          <li v-for="(problem, index) in recovery.problems" :key="index" class="break-words px-4 py-2 text-fg-muted">
            <span class="font-medium text-fg">{{ problem.target ? nameOf(problem.target) : 'All settings' }}</span>
            <span v-if="problem.path.length"> · {{ problem.path.join('.') }}</span>: {{ problem.message }}
          </li>
        </ul>
        <fieldset v-if="hasGroups" class="flex flex-col gap-2">
          <legend class="mb-2 text-sm font-medium text-fg">Settings to reset</legend>
          <Checkbox
            v-for="target in groups"
            :key="nameOf(target)"
            :label="nameOf(target)"
            :model-value="chosen.includes(nameOf(target))"
            :disabled="isBusy"
            @update:model-value="(isChosen) => choose(nameOf(target), isChosen)"
          />
        </fieldset>
        <p v-else class="text-sm text-fg-muted">The saved settings can’t be read, so all of them have to be reset.</p>
        <div class="flex flex-wrap gap-2">
          <Button v-if="hasGroups" variant="solid" tone="danger" :disabled="!chosen.length || isBusy" @click="resetChosen">
            Reset selected settings…
          </Button>
          <Button :disabled="isBusy" @click="resetAll">Reset all settings…</Button>
        </div>
      </template>
      <p v-for="problem in problems" :key="problem" role="alert" class="text-sm text-danger">{{ problem }}</p>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, ref, toRaw, watch } from 'vue';
import { confirm } from '@apackdev/sdk/fe';
import { settingsTargetPath, type SettingsRecovery, type SettingsTarget } from '@apackdev/sdk/types';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import Checkbox from '@apackdev/ui/design/Checkbox';
import { windowSettings } from '@/runtime/settings';
import { restartApp } from '@/views/settings/restart';

/** What is shown in place of the app while its stored settings are none it can start from */
const props = defineProps<{ recovery: SettingsRecovery }>();

const nameOf = (target: SettingsTarget) => settingsTargetPath(target).join('/');

const isRepaired = computed(() => props.recovery.problems.length === 0);
const groups = computed(() => [
  ...new Map(props.recovery.problems.flatMap(({ target }) => (target ? [[nameOf(target), target] as const] : []))).values(),
]);
/** Whether each problem is in the settings of somebody, which can go without the others */
const hasGroups = computed(() => props.recovery.problems.every(({ target }) => target));

const chosen = ref<string[]>([]);
watch(
  groups,
  (all) => {
    chosen.value = all.map(nameOf);
  },
  { immediate: true },
);
function choose(name: string, isChosen: boolean) {
  chosen.value = isChosen ? [...chosen.value, name] : chosen.value.filter((each) => each !== name);
}

const problems = ref<readonly string[]>([]);
const isBusy = ref(false);

async function reset(what: 'all' | SettingsTarget[], question: { title: string; text: string }) {
  // What is asked about is what is reset: should they have changed by the answer, the host refuses
  const version = { ...props.recovery.version };
  if (!(await confirm({ ...question, action: 'Reset', danger: true }))) return;
  isBusy.value = true;
  problems.value = [];
  const result = await windowSettings.recover({ version, reset: what });
  if (result.status === 'refused') problems.value = result.problems;
  isBusy.value = false;
}

const resetChosen = () =>
  reset(
    groups.value.filter((target) => chosen.value.includes(nameOf(target))).map((target) => toRaw(target)),
    {
      title: 'Reset the selected settings?',
      text: `These go back to their defaults: ${chosen.value.join(', ')}. All other settings are kept. This can’t be undone.`,
    },
  );
const resetAll = () =>
  reset('all', {
    title: 'Reset all settings?',
    text: 'This includes settings of packs that aren’t available right now. This can’t be undone.',
  });

async function restart() {
  try {
    await restartApp();
  } catch (error) {
    problems.value = [errorMessage(error)];
  }
}
</script>
