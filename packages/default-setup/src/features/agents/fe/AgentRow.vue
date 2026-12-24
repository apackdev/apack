<template>
  <div role="group" :aria-label="agent.name" class="flex min-w-0 flex-col gap-3">
    <div class="flex min-w-0 items-start justify-between gap-4">
      <h4 class="truncate text-sm font-medium text-fg">{{ agent.name }}</h4>
      <Switch
        label="Can be chosen"
        :model-value="!own.off"
        :disabled="isOnly"
        :hint="isOnly ? 'At least one has to be.' : undefined"
        @update:model-value="(isOn) => keep({ off: !isOn })"
      />
    </div>
    <div class="flex min-w-0 flex-wrap items-end gap-3">
      <TextField
        class="w-40"
        label="Name"
        :placeholder="agent.name"
        :model-value="typed.name ?? own.name ?? ''"
        @update:model-value="(name) => write({ name })"
      />
      <TextField
        class="min-w-60 flex-1"
        label="Program"
        placeholder="Found by itself when empty"
        spellcheck="false"
        :model-value="typed.program ?? own.program ?? ''"
        @update:model-value="(program) => write({ program })"
      />
      <Button :loading="checks[agent.id] === 'checking'" :aria-label="`Check ${agent.name}`" @click="checkIt">Check</Button>
    </div>
    <AgentState :agent="agent" :check="program === checkedAt ? checks[agent.id] : undefined" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { notify, useSavedSetting } from '@apackdev/sdk/fe';
import { useDebouncedSave } from '@apackdev/ui/composables/useDebounce';
import Button from '@apackdev/ui/design/Button';
import Switch from '@apackdev/ui/design/Switch';
import TextField from '@apackdev/ui/design/TextField';
import { useAgentChecks } from '#extensions/app/agent-checks.ts';
import AgentState from '#extensions/app/AgentState.vue';
import { useSettings } from '#generated/fe.ts';
import type { AgentInfo } from '../be/views.ts';

/** What can be set of an agent, and whether it can be talked to */
const { agent } = defineProps<{
  agent: AgentInfo;
  /** No other agent can be chosen, so that this one has to stay */
  isOnly: boolean;
}>();

interface Own {
  name?: string;
  off?: boolean;
  program?: string;
}

const settings = useSettings('agents');
const { value: own, change } = useSavedSetting<Own>(
  () => settings.value.value?.agents[agent.id] ?? {},
  async (value) => {
    const result = await settings.set({ path: ['agents', agent.id], value });
    if (result.status === 'refused') notify({ kind: 'error', title: `${agent.name} was not changed`, text: result.problems.join('; ') });
    return result;
  },
);

/** Keeps what was changed, without what it leaves as it is by itself */
function keep(changed: Own) {
  change(Object.fromEntries(Object.entries({ ...own.value, ...changed }).filter(([, value]) => value)));
}

/** What is being written, which is kept once the user pauses */
const typed = ref<Pick<Own, 'name' | 'program'>>({});
const { debounced: keepSoon, flush: keepNow } = useDebouncedSave(() => {
  const { name, program } = typed.value;
  typed.value = {};
  keep({ ...(name !== undefined && { name: name.trim() }), ...(program !== undefined && { program: program.trim() }) });
});
function write(change: Pick<Own, 'name' | 'program'>) {
  Object.assign(typed.value, change);
  keepSoon();
}

const { checks, check } = useAgentChecks();
/** The path it is looked for at. What came of a check says nothing of another one */
const program = computed(() => (typed.value.program ?? own.value.program ?? '').trim());
const checkedAt = ref<string>();
function checkIt() {
  checkedAt.value = program.value;
  keepNow();
  void check(agent.id);
}
</script>
