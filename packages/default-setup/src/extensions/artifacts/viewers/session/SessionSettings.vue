<template>
  <section :aria-labelledby="id">
    <h4 :id="id" class="text-sm font-semibold text-fg">Settings</h4>
    <p class="mt-0.5 text-xs text-fg-subtle">{{ applies }}</p>
    <p v-if="plan" class="mt-0.5 text-xs text-fg-subtle"
      >Plan mode is on: the agent changes nothing until you approve its plan, whatever is allowed below.</p
    >
    <dl v-if="held.length > 0" class="mt-4 space-y-4">
      <div v-for="{ name, setting } in held" :key="name">
        <dt class="text-sm font-medium text-fg">{{ setting.title }}</dt>
        <dd class="mt-0.5 text-sm text-fg">{{ nameOfValue(setting, values[name]) }}</dd>
        <dd class="mt-0.5 text-xs text-fg-subtle">This can't be changed while the agent works on its goal.</dd>
      </div>
    </dl>
    <SchemaForm class="mt-4" :schema="free" :model-value="values" :save="save" :reset="reset" />
  </section>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import type { SettingsWriteResult } from '@apackdev/sdk';
import SchemaForm, { startOf } from '@apackdev/ui/components/SchemaForm';
import { ask } from '#generated/events.ts';
import { nameOfValue } from '#extensions/blocks/input/request/setting-words.ts';
import type { AgentInfo } from '#features/agents/be/views.ts';

/** What an agent is set to in a thread, which each of its next turns goes by */
const {
  threadId,
  agent,
  settings,
  plan,
  fixed = [],
} = defineProps<{
  threadId: IdOf;
  agent: AgentInfo;
  /** Absent where the thread has no session with it yet: each is what it is by itself */
  settings?: Record<string, unknown>;
  /** Whether its next turn is to plan */
  plan?: boolean;
  /** Those that are what its goal needs them to be, for as long as it works towards it */
  fixed?: string[];
}>();

const id = useId();
const all = computed(() => Object.entries(agent.settings.properties));
const held = computed(() => all.value.filter(([name]) => fixed.includes(name)).map(([name, setting]) => ({ name, setting })));
/** From when on a change holds, which for some of them is a turn under way */
const applies = computed(() => {
  const atOnce = agent.atOnce.filter((name) => !fixed.includes(name)).map((name) => agent.settings.properties[name].title);
  if (atOnce.length === 0) return 'Changes apply from the next turn.';
  return `A change to ${atOnce.join(' or ')} applies at once, any other from the next turn.`;
});
const free = computed(() => ({ ...agent.settings, properties: Object.fromEntries(all.value.filter(([name]) => !fixed.includes(name))) }));
const values = computed(() => settings ?? startOf(free.value));

async function change(name: string, value: unknown): Promise<SettingsWriteResult> {
  const outcome = await ask('agents', 'changeSettings', { threadId, agent: agent.id, change: { [name]: value } });
  return outcome.ok ? { status: 'saved' } : { status: 'refused', problems: [outcome.failure.message] };
}

const save = ([name]: readonly string[], value: unknown) => change(name, value);
const reset = ([name]: readonly string[]) => change(name, null);
</script>
