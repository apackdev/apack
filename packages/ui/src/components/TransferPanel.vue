<template>
  <div class="min-w-0">
    <ActionRow :label="label" :help="words">
      <Segmented v-if="formats" v-model="format" label="Format" hide-label :options="formats" :disabled="step.at !== 'idle'" />
      <Button :icon="WORDS[kind].icon" :loading="isBusy" :disabled="step.at === 'choosing'" :aria-label="`${label}…`" @click="start">
        {{ WORDS[kind].action }}…
      </Button>
    </ActionRow>

    <div v-if="step.at === 'choosing'" class="mt-3 flex min-w-0 flex-col gap-3 rounded-md border border-line p-3">
      <p class="truncate font-mono text-xs text-fg-subtle" :title="step.path">{{ step.path }}</p>
      <slot name="choose" :found="step.found" :path="step.path" />
      <div class="flex items-center gap-2">
        <Button variant="solid" tone="accent" :disabled="actionDisabled" @click="go(step.path, step.found)">{{
          action ?? WORDS[kind].action
        }}</Button>
        <Button variant="ghost" @click="step = { at: 'idle' }">Cancel</Button>
      </div>
    </div>

    <TransferEnd :result="result" :failed="`${WORDS[kind].action} failed`" />
  </div>
</template>

<script lang="ts">
export type { TransferResult } from './TransferEnd.vue';

export interface TransferFormat {
  value: string;
  label: string;
  /** What one gets, said while it is the one chosen */
  help?: string;
}

const WORDS = { import: { action: 'Import', icon: Upload }, export: { action: 'Export', icon: Download } };
</script>

<script setup lang="ts" generic="Found = undefined">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { Download, Upload } from 'lucide-vue-next';
import { notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import ActionRow from '../design/ActionRow.vue';
import Button from '../design/Button.vue';
import Segmented from '../design/Segmented.vue';
import TransferEnd, { type TransferResult } from './TransferEnd.vue';

/**
 * Brings something in from a file or a folder, or writes it out to one: asks where, does it, and says how it went. If the
 * panel is gone by then, a notice says it.
 */
const props = withDefaults(
  defineProps<{
    kind: 'import' | 'export';
    /** What it does, in full: `Import notes` */
    label: string;
    help?: string;
    /** What is asked for */
    from?: 'folder' | 'file';
    /** The ways it can be written, to choose one of */
    formats?: readonly TransferFormat[];
    /** Reads what is there, for the person to choose what of it goes: in the slot `choose`, which then comes before `run` */
    look?: (path: string) => Promise<Found>;
    /** What the button under that says: `Import 12 items` */
    action?: string;
    actionDisabled?: boolean;
    run: (what: { path: string; format: string; found: Found }) => Promise<TransferResult>;
  }>(),
  { from: 'folder', help: undefined, formats: undefined, look: undefined, action: undefined },
);

defineSlots<{ /** What was found where the person pointed, to choose from */ choose?(scope: { found: Found; path: string }): unknown }>();

type Step = { at: 'idle' } | { at: 'looking' } | { at: 'choosing'; path: string; found: Found } | { at: 'running' };
const step = shallowRef<Step>({ at: 'idle' });
const isBusy = computed(() => step.value.at === 'looking' || step.value.at === 'running');
const format = ref(props.formats?.[0]?.value ?? '');
const words = computed(() => [props.help, props.formats?.find(({ value }) => value === format.value)?.help].filter(Boolean).join(' '));
const result = shallowRef<TransferResult>();

let isGone = false;
onBeforeUnmount(() => {
  isGone = true;
});

async function start() {
  const path = await window.electronAPI?.fileUtils.selectPath({ type: props.from === 'file' ? 'file' : 'directory' });
  if (typeof path !== 'string' || step.value.at !== 'idle') return;
  result.value = undefined;
  if (!props.look) return go(path, undefined as Found);
  step.value = { at: 'looking' };
  try {
    step.value = { at: 'choosing', path, found: await props.look(path) };
  } catch (error) {
    end({ failed: errorMessage(error) });
  }
}

async function go(path: string, found: Found) {
  step.value = { at: 'running' };
  end(await props.run({ path, format: format.value, found }).catch((error): TransferResult => ({ failed: errorMessage(error) })));
}

function end(ended: TransferResult) {
  step.value = { at: 'idle' };
  result.value = ended;
  if (!isGone) return;
  if ('failed' in ended)
    notify({ kind: 'error', title: `Couldn't ${props.label.charAt(0).toLowerCase()}${props.label.slice(1)}`, text: ended.failed });
  else notify({ kind: ended.problems?.length ? 'warning' : 'success', title: ended.done, text: ended.path });
}
</script>
