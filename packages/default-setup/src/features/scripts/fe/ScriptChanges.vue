<template>
  <div class="flex flex-col">
    <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 text-xs text-fg-muted">
      <Segmented v-if="isBehind" v-model="base" label="What yours is compared with" hide-label size="sm" :options="BASES" />
      <span v-else>What the app ships is on the left, yours on the right.</span>
      <span v-if="others.length > 0">Other changes: {{ others.join(', ') }}.</span>
    </div>
    <DiffEditor
      v-model:modified="code"
      class="min-h-0 flex-1"
      :original="(base === 'shipped' ? script.shipped?.code : script.startedFrom) ?? ''"
      language="javascript"
      label="What you changed"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { isEqual } from '@apackdev/sdk/utils/pure';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import Segmented from '@apackdev/ui/design/Segmented';
import type { ScriptFields, ScriptItem } from '../model/items.ts';

/** What the user made of a shipped script, beside what they made it of. Theirs can be written in here too */
const props = defineProps<{ script: ScriptItem }>();
const code = defineModel<string>('code', { required: true });

const BASES = [
  { value: 'shipped', label: 'What the app ships now' },
  { value: 'start', label: 'What you began with' },
] as const;
const base = ref<(typeof BASES)[number]['value']>('shipped');
const isBehind = computed(() => props.script.shipped?.code !== props.script.startedFrom);

const NAMES: Partial<Record<keyof ScriptFields, string>> = {
  label: 'its name',
  description: 'its description',
  category: 'its category',
  params: 'what it takes',
  output: 'what it answers',
};
/** What else is another than what the app ships, in words */
const others = computed(() =>
  (Object.keys(NAMES) as (keyof ScriptFields)[])
    .filter((field) => !isEqual(props.script[field], props.script.shipped?.[field]))
    .map((field) => NAMES[field]),
);
</script>
