<template>
  <p v-if="changes.length > 0" class="text-xs text-fg-subtle">{{ lead }} {{ changes.join(', ') }}.</p>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { SettingsSchema } from '#features/agents/be/settings-schema.ts';
import { nameOfValue } from './setting-words.ts';

/** What an answer changes for the turns that follow, in the words of the session's settings */
const { settings, schema } = defineProps<{
  /** How the sentence starts that says it */
  lead: string;
  settings: Record<string, unknown>;
  /** Those of the agent that asks. Until they are known there is nothing to say it in */
  schema?: SettingsSchema;
}>();

const changes = computed(() =>
  Object.entries(settings).flatMap(([name, value]) => {
    const setting = schema?.properties[name];
    return setting ? [`${setting.title} to “${nameOfValue(setting, value)}”`] : [];
  }),
);
</script>
