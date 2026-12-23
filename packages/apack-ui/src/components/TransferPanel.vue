<template>
  <div class="flex min-w-0 flex-col gap-3">
    <ActionRow :label="label" :help="words">
      <Segmented v-if="formats" v-model="format" label="Format" hide-label :options="formats" :disabled="step.at !== 'idle'" />
      <Button :icon="WORDS[kind].icon" :loading="isBusy" :disabled="step.at === 'choosing'" :aria-label="`${label}…`" @click="start">
        {{ WORDS[kind].action }}…
      </Button>
    </ActionRow>

    <div v-if="step.at === 'choosing'" class="flex min-w-0 flex-col gap-3 rounded-md border border-line p-3">
      <p class="truncate font-mono text-xs text-fg-subtle" :title="step.path">{{ step.path }}</p>
      <slot name="choose" :found="step.found" :path="step.path" />
      <div class="flex items-center gap-2">
        <Button variant="solid" tone="accent" :disabled="actionDisabled" @click="go(step.path, step.found)">{{
          action ?? WORDS[kind].action
        }}</Button>
        <Button variant="ghost" @click="step = { at: 'idle' }">Cancel</Button>
      </div>
    </div>

    <!-- It is there before it has anything to say, so that a screen reader says what comes into it -->
    <div role="status" class="min-w-0 text-xs empty:hidden">
      <div v-if="result" class="flex min-w-0 flex-col gap-1 rounded-md border border-line p-3">
        <p class="flex items-start gap-1.5 font-medium" :class="'failed' in result ? 'text-danger' : 'text-success'">
          <component :is="'failed' in result ? CircleAlert : CircleCheck" :size="14" class="mt-px shrink-0" aria-hidden="true" />
          {{ 'failed' in result ? `${WORDS[kind].action} failed` : result.done }}
        </p>
        <p v-if="'failed' in result" class="whitespace-pre-line break-words text-fg-muted">{{ result.failed }}</p>
        <template v-else>
          <p v-for="detail in result.details" :key="detail" class="text-fg-muted">{{ detail }}</p>
          <p v-if="result.path" class="flex min-w-0 items-center gap-2 text-fg-muted">
            <span class="min-w-0 truncate font-mono" :title="result.path">{{ result.path }}</span>
            <Button v-if="showInFolder" class="shrink-0" size="sm" variant="ghost" @click="showInFolder(result.path)"
              >Show in folder</Button
            >
          </p>
          <ul v-if="result.problems?.length" class="list-disc pl-4 text-warning">
            <li v-for="(problem, index) in result.problems" :key="index" class="break-words">{{ problem }}</li>
          </ul>
        </template>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
/** How a transfer ended: what is done, in one line, or why it isn't */
export type TransferResult =
  | {
      done: string;
      /** More of what is done, a line each: `Prompts: 3 added, 1 replaced` */
      details?: readonly string[];
      /** The file or the folder that was written */
      path?: string;
      /** What stayed behind while the rest went through */
      problems?: readonly string[];
    }
  | { failed: string };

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
import { CircleAlert, CircleCheck, Download, Upload } from 'lucide-vue-next';
import { notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import ActionRow from '../design/ActionRow.vue';
import Button from '../design/Button.vue';
import Segmented from '../design/Segmented.vue';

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
const showInFolder = window.electronAPI?.shell.showItemInFolder;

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
  if ('failed' in ended) notify({ kind: 'error', title: `${props.label}: failed`, text: ended.failed });
  else notify({ kind: ended.problems?.length ? 'warning' : 'success', title: ended.done, text: ended.path });
}
</script>
