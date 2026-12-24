<template>
  <div class="flex flex-col gap-3 p-3">
    <SchemaForm v-if="takesSomething" ref="form" v-model="given" :schema="script.params" />
    <p v-else class="text-sm text-fg-subtle">It takes nothing.</p>

    <p class="flex items-center gap-2 text-xs text-fg-subtle">
      It runs as it is written here, saved or not <Kbd v-if="shortcuts.run" :shortcut="shortcuts.run" />
    </p>

    <p v-if="stopper" role="status" class="flex items-center gap-2 text-sm text-fg-muted">
      <Spinner size="sm" /> <span class="min-w-0 truncate">{{ said ?? 'Running' }}</span>
    </p>
    <template v-else-if="ended">
      <p class="text-xs text-fg-subtle">{{ ended.words }} after {{ formatDuration(ended.took) }}</p>
      <p v-if="ended.problem" role="alert" class="whitespace-pre-wrap break-words rounded-md bg-danger/10 px-2.5 py-2 text-sm text-danger">
        {{ ended.problem }}
      </p>
      <ResultValue v-else-if="'value' in ended" :value="ended.value" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, useTemplateRef } from 'vue';
import SchemaForm, { startOf } from '@apackdev/ui/components/SchemaForm';
import Kbd from '@apackdev/ui/design/Kbd';
import Spinner from '@apackdev/ui/design/Spinner';
import { formatDuration } from '@apackdev/ui/format';
import type { ScriptFields } from '../model/items.ts';
import ResultValue from '../shared/ResultValue.vue';
import { useFeature } from '#generated/fe.ts';

/** Runs a script with what is filled in, and shows what came of it */
const props = defineProps<{ script: ScriptFields }>();

const { run, shortcuts } = useFeature('scripts');
const takesSomething = computed(() => Object.keys(props.script.params.properties).length > 0);
const given = ref(startOf(props.script.params) as Record<string, unknown>);
const form = useTemplateRef('form');

/** What stops the run that is going on */
const stopper = shallowRef<AbortController>();
/** The last thing it said of itself */
const said = ref<string>();
const ended = shallowRef<{ words: string; took: number; problem?: string; value?: unknown }>();

async function start() {
  if (stopper.value || form.value?.check() === false) return;
  const { signal } = (stopper.value = new AbortController());
  const { kind, label, params, code } = props.script;
  const from = performance.now();
  said.value = undefined;
  const came = (words: string, what: { problem?: string; value?: unknown } = {}) => {
    ended.value = { words, took: performance.now() - from, ...what };
  };
  try {
    const script = { kind, label, category: '', params, code };
    const answer = await run.run({ script, params: given.value }, { signal, heard: (text) => (said.value = text) });
    if (answer.ok) came('Done', { value: answer.value });
    else came('It failed', { problem: answer.failure.message });
  } catch (error) {
    // Stopping it is all that ends it like this
    if (!signal.aborted) throw error;
    came('Stopped');
  } finally {
    stopper.value = undefined;
  }
}
const stop = () => stopper.value?.abort();
onScopeDispose(stop);

defineExpose({ start, stop, isRunning: computed(() => stopper.value !== undefined) });
</script>
