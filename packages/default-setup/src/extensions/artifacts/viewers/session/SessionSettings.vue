<template>
  <section :aria-labelledby="id">
    <h4 :id="id" class="text-sm font-semibold text-fg">Settings</h4>
    <p class="mt-0.5 text-xs text-fg-subtle">{{ applies }}</p>
    <SchemaForm class="mt-4" :schema="shown" :model-value="settings ?? startOf(shown)" :save="save" :reset="reset" />
  </section>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import type { IdOf } from '@apackdev/sdk/define';
import type { SettingsWriteResult } from '@apackdev/sdk';
import SchemaForm, { startOf } from '@apackdev/ui/components/SchemaForm';
import { ask } from '#generated/events.ts';
import type { AgentInfo } from '#features/agents/be/views.ts';

/** What an agent is set to in a thread, which each of its next turns goes by, but for what is chosen under the message */
const { threadId, agent, settings } = defineProps<{
  threadId: IdOf;
  agent: AgentInfo;
  /** Absent where the thread has no session with it yet: each is what it is by itself */
  settings?: Record<string, unknown>;
}>();

const id = useId();
const shown = computed(() => {
  const own = Object.entries(agent.settings.properties).filter(([, setting]) => !setting['x-under-message']);
  return { ...agent.settings, properties: Object.fromEntries(own) };
});
/** From when on a change holds, which for some of them is a turn under way */
const applies = computed(() => {
  const atOnce = agent.atOnce.flatMap((name) => shown.value.properties[name]?.title ?? []);
  if (atOnce.length === 0) return 'Changes apply from the next turn.';
  return `A change to ${atOnce.join(' or ')} applies at once, any other from the next turn.`;
});

async function change(name: string, value: unknown): Promise<SettingsWriteResult> {
  const outcome = await ask('agents', 'changeSettings', { threadId, agent: agent.id, change: { [name]: value } });
  return outcome.ok ? { status: 'saved' } : { status: 'refused', problems: [outcome.failure.message] };
}

const save = ([name]: readonly string[], value: unknown) => change(name, value);
const reset = ([name]: readonly string[]) => change(name, null);
</script>
