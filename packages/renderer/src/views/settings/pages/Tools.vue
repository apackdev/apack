<template>
  <Section
    v-if="settings"
    title="Command-line tools"
    help="Each is looked for where it is usually installed. Give its path to use another one."
    frame="lined"
  >
    <template #actions><SaveStatus v-bind="save" /></template>
    <div v-for="{ id, label, hint, install } in TOOLS" :key="id" class="flex flex-col gap-1.5 px-4 py-3">
      <div class="flex items-end gap-2">
        <TextField
          class="flex-1"
          :label="label"
          placeholder="Found by itself when empty"
          spellcheck="false"
          :model-value="typed[id] ?? paths[id] ?? ''"
          @update:model-value="(path) => write(id, path)"
        >
          <template v-if="results[id]?.status === 'success'" #after>
            <CircleCheck :size="14" class="mr-2 shrink-0 text-success" aria-label="Works" />
          </template>
        </TextField>
        <Button
          :loading="results[id]?.status === 'testing'"
          :aria-label="`Test ${label}`"
          @click="send({ type: 'CLI.TEST', provider: id })"
        >
          Test
        </Button>
      </div>
      <p v-if="results[id]?.status === 'error'" role="alert" class="break-words text-xs text-danger">{{ results[id].error }}</p>
      <p class="flex items-center gap-1 text-xs text-fg-subtle">
        {{ hint }} <code class="ml-1 truncate rounded bg-sunken px-1.5 py-0.5 font-mono text-fg-muted">{{ install }}</code>
        <CopyButton :text="install" :label="`Copy what installs ${label}`" />
      </p>
    </div>
  </Section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { CircleCheck } from 'lucide-vue-next';
import { useHostState } from '@apackdev/host/fe';
import { untypedUseSettings, useSavedSetting } from '@apackdev/sdk/fe';
import { resolveName } from '@apackdev/sdk/ids';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import CopyButton from '@apackdev/ui/design/CopyButton';
import Section from '@apackdev/ui/design/Section';
import TextField from '@apackdev/ui/design/TextField';
import SaveStatus from '@/views/settings/SaveStatus.vue';
import { useSettingsSaves } from '@/views/settings/save';

/** Where the programs are that the shipped Code feature runs, which are its settings */
const CODE = { kind: 'feature', featureRef: resolveName('code', 'default-setup') } as const;

const TOOLS = [
  { id: 'claude-code', label: 'Claude Code CLI', hint: 'Install with npm:', install: 'npm install -g @anthropic-ai/claude-code' },
  { id: 'codex', label: 'Codex CLI', hint: 'Install with npm:', install: 'npm install -g @openai/codex' },
  { id: 'git', label: 'Git', hint: 'Install from git-scm.com, or with Homebrew:', install: 'brew install git' },
];

const { state, send } = useHostState('settings');
const results = computed(() => state.value.data.cliTestResults ?? {});

const { value: settings } = untypedUseSettings<{ cliPaths?: Record<string, string> }>(CODE);
const { save, update } = useSettingsSaves();
const { value: paths, change } = useSavedSetting<Record<string, string>>(
  () => ({ ...settings.value?.cliPaths }),
  (value) => update(CODE, ['cliPaths'], value),
);

/** The paths being typed, by tool. They are kept apart, since a test stores the path it finds for another tool meanwhile */
const typed = ref<Record<string, string>>({});
const { debounced: keepSoon } = useDebouncedSave(() => {
  change({ ...paths.value, ...Object.fromEntries(Object.entries(typed.value).map(([id, path]) => [id, path.trim()])) });
  typed.value = {};
});
function write(id: string, path: string) {
  typed.value[id] = path;
  keepSoon();
}
</script>
