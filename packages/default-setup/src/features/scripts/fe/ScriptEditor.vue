<template>
  <EmptyState
    v-if="script.data === null"
    class="h-full"
    :icon="SquareFunction"
    title="This script is no longer available"
    text="It was deleted, or its pack is turned off."
  >
    <Button @click="emit('close')">All scripts</Button>
  </EmptyState>
  <!-- It can have the focus, so that Tab goes on from here once nothing in it has it -->
  <section
    v-else-if="form.fields && script.data"
    ref="editor"
    tabindex="-1"
    :aria-label="form.fields.label"
    class="flex h-full min-h-0 flex-col outline-none"
  >
    <header class="flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
      <component :is="KIND_ICONS[form.fields.kind]" :size="15" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      <TextField ref="name" v-model="form.fields.label" label="Name" hide-label bare class="min-w-0 flex-1 text-base font-medium" />
      <OriginBadge :origin="script.data.origin" />
      <Button
        v-if="script.data.shipped"
        size="sm"
        variant="ghost"
        :icon="GitCompare"
        :aria-pressed="isComparing"
        :class="isComparing && 'bg-selected'"
        @click="isComparing = !isComparing"
      >
        Changes
      </Button>
      <Button v-if="runner?.isRunning" size="sm" :icon="Square" @click="runner.stop()">Stop</Button>
      <Button v-else size="sm" :icon="Play" @click="tryIt">Run</Button>
      <Button size="sm" variant="solid" tone="accent" :disabled="!form.dirty" :loading="form.saving" @click="save">Save</Button>
      <Menu :items="menuItems" align="end"><IconButton :icon="Ellipsis" label="More actions" size="sm" /></Menu>
    </header>

    <LoadState :of="script" what="the script" />
    <Banner v-if="form.failure" tone="danger">Couldn't save the script: {{ form.failure.message }}</Banner>
    <Banner v-if="isBehind && !isComparing" tone="info">
      The built-in version has changed since you edited this script.
      <template #actions><Button size="sm" @click="isComparing = true">Compare</Button></template>
    </Banner>

    <div class="@container min-h-0 flex-1 overflow-y-auto">
      <div class="flex min-h-full flex-col @4xl:h-full @4xl:flex-row">
        <div class="flex h-[60vh] min-w-0 shrink-0 flex-col @4xl:h-full @4xl:flex-1">
          <ScriptChanges
            v-if="isComparing && script.data.shipped"
            v-model:code="form.fields.code"
            :script="form.fields"
            class="min-h-0 flex-1"
          />
          <CodeEditor v-else v-model:value="form.fields.code" class="min-h-0 flex-1" :libs="libs" :label="`Code of ${form.fields.label}`" />
          <p class="shrink-0 border-t border-line px-3 py-1.5 text-xs text-fg-subtle">
            {{ form.fields.kind === 'prompt' ? 'The text the code returns is sent to the model.' : 'What the code returns is its result.' }}
            It can do anything the app can, and use your files and programs too:
            <code class="font-mono">await import('node:fs/promises')</code>
          </p>
        </div>
        <aside
          class="shrink-0 grow border-t border-line bg-base @4xl:w-80 @4xl:grow-0 @4xl:overflow-y-auto @4xl:border-l @4xl:border-t-0 @5xl:w-96"
          :aria-label="side === 'run' ? 'Run' : 'Details'"
        >
          <div class="px-3 pt-3">
            <Segmented v-model="side" label="Show" hide-label size="sm" :options="SIDES" />
          </div>
          <ScriptRun v-show="side === 'run'" ref="runner" :script="form.fields" />
          <ScriptDetails
            v-show="side === 'details'"
            v-model:description="form.fields.description"
            v-model:category="form.fields.category"
            v-model:params="form.fields.params"
            v-model:output="form.fields.output"
            :kind="form.fields.kind"
            :categories="categories"
          >
            <p v-if="script.data.updatedAt" class="text-xs text-fg-subtle">Changed {{ formatRelativeTime(script.data.updatedAt, now) }}</p>
          </ScriptDetails>
        </aside>
      </div>
    </div>
  </section>
  <LoadState v-else :of="script" what="the script" />
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { Copy, Download, Ellipsis, GitCompare, Hash, Play, Square, SquareFunction } from 'lucide-vue-next';
import { focusUnlessCovered, notify, useDraft, usePageCommands, usePlace } from '@apackdev/sdk/fe';
import Banner from '@apackdev/ui/design/Banner';
import Button from '@apackdev/ui/design/Button';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import LoadState from '@apackdev/ui/design/LoadState';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Segmented from '@apackdev/ui/design/Segmented';
import TextField from '@apackdev/ui/design/TextField';
import { useNow } from '@apackdev/ui/composables/useNow';
import { formatRelativeTime } from '@apackdev/ui/format';
import { useDslLibs } from '@apackdev/ui/monaco/scripts';
import { paramTypes } from '../model/type-of.ts';
import { askToRemove, removalItem } from '../shared/ask-to-remove.ts';
import { exportChosen } from '../shared/choose-files.ts';
import OriginBadge from '../shared/OriginBadge.vue';
import { useRunKeys } from '../shared/run-keys.ts';
import type { ScriptSummary } from '../views.ts';
import { useFeature } from '#generated/fe.ts';
import { KIND_ICONS } from './kinds.ts';
import ScriptChanges from './ScriptChanges.vue';
import ScriptDetails from './ScriptDetails.vue';
import ScriptRun from './ScriptRun.vue';

const props = defineProps<{
  id: string;
  /** It was made a moment ago, so its name is what a person writes first */
  isNew: boolean;
  /** All there are, for the categories they are in */
  scripts: readonly ScriptSummary[];
}>();
const emit = defineEmits<{ open: [id: string]; close: [] }>();

const { view, run, shortcuts } = useFeature('scripts');
const script = view.byId(() => ({ id: props.id }));
const now = useNow();
usePlace().breadcrumbs(() => [{ label: script.data?.label }]);

const form = useDraft(() => script.data);
async function save() {
  if (!form.dirty || !form.fields) return;
  if (!form.fields.label.trim()) return name.value?.focus();
  await form.save((changes) => run.change({ id: props.id, changes }));
}

const editor = useTemplateRef<HTMLElement>('editor');
const name = useTemplateRef('name');
watch(
  () => form.fields !== undefined,
  async (isReady) => {
    if (!isReady) return;
    await nextTick();
    focusUnlessCovered(() => {
      if (!props.isNew) return editor.value?.focus();
      name.value?.focus();
      name.value?.select();
    });
  },
  { immediate: true },
);

const libs = useDslLibs('script', () => form.fields && paramTypes(form.fields.params));
const categories = computed(() => [...new Set(props.scripts.map(({ category }) => category))].toSorted((a, b) => a.localeCompare(b)));

const SIDES = [
  { value: 'details', label: 'Details' },
  { value: 'run', label: 'Run' },
] as const;
const side = ref<(typeof SIDES)[number]['value']>('details');
const runner = useTemplateRef('runner');
/** Runs it, or shows what it has to be given first */
function tryIt() {
  side.value = 'run';
  void nextTick(() => runner.value?.start());
}

const isComparing = ref(false);
/** What the pack ships now isn't what the user began with */
const isBehind = computed(() => script.data?.shipped !== undefined && script.data.shipped.code !== script.data.startedFrom);

const menuItems = (): MenuItem[] => {
  const about = script.data;
  const removal = about && removalItem([about], () => void remove());
  return [
    { label: 'Duplicate', icon: Copy, run: () => void duplicate() },
    { label: 'Export…', icon: Download, run: () => void exportChosen('script', [props.id], run.exportTo) },
    { label: 'Copy ID', icon: Hash, run: () => void copyId() },
    ...(removal ? [{ separator: true } as const, removal] : []),
  ];
};

async function duplicate() {
  const copied = await run.duplicate({ id: props.id });
  if (copied.ok) emit('open', copied.value);
  else notify({ kind: 'error', title: "Couldn't duplicate the script", text: copied.failure.message });
}

async function copyId() {
  await navigator.clipboard.writeText(props.id);
  notify({ kind: 'success', title: 'Copied', text: props.id });
}

async function remove() {
  const about = script.data;
  if (!about || !(await askToRemove('script', [about]))) return;
  const removed = await run.remove({ ids: [about.id] });
  if (!removed.ok)
    return notify({
      kind: 'error',
      title: about.origin === 'own' ? "Couldn't delete the script" : "Couldn't reset the script",
      text: removed.failure.message,
    });
  form.reset();
  isComparing.value = false;
  if (about.origin === 'own') emit('close');
}

usePageCommands({ save: () => void save(), run: tryIt });
useRunKeys(editor, () => shortcuts.run, tryIt);
</script>
