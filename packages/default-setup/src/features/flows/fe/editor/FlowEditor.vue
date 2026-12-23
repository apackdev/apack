<template>
  <EmptyState
    v-if="stored.data === null"
    class="h-full"
    :icon="FlowIcon"
    title="This flow is gone"
    text="It was deleted, or the pack it came with is off."
  >
    <Button @click="emit('close')">All flows</Button>
  </EmptyState>
  <!-- It takes the focus, so that its keys are heard after a press beside a field too -->
  <section
    v-else-if="document && stored.data && catalog.data"
    ref="editor"
    tabindex="-1"
    :aria-label="document.label"
    class="flex h-full min-h-0 flex-col outline-none"
  >
    <header class="flex h-header shrink-0 items-center gap-2 border-b border-line px-3">
      <component :is="FlowIcon" :size="15" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      <TextField
        ref="name"
        bare
        class="min-w-0 flex-1 text-base font-medium"
        label="Name"
        hide-label
        :model-value="document.label"
        @update:model-value="edit({ ...document, label: $event }, 'label')"
      />
      <OriginBadge :origin="stored.data.origin" />
      <Switch label="On" :model-value="stored.data.enabled" @update:model-value="turn" />
      <span class="flex shrink-0">
        <IconButton :icon="Undo2" label="Undo" shortcut="cmd+z" size="sm" :disabled="!canUndo" @click="undo" />
        <IconButton :icon="Redo2" label="Redo" shortcut="cmd+shift+z" size="sm" :disabled="!canRedo" @click="redo" />
      </span>
      <Button
        v-if="stored.data.shipped"
        size="sm"
        variant="ghost"
        :icon="GitCompare"
        :aria-pressed="comparedWith === 'shipped'"
        :class="comparedWith === 'shipped' && 'bg-selected'"
        @click="comparedWith = comparedWith === 'shipped' ? undefined : 'shipped'"
      >
        Changes
      </Button>
      <Button v-if="ran?.status === 'active'" size="sm" :icon="Square" @click="run.stop({ run: ran.id })">Stop</Button>
      <Button v-else size="sm" :icon="Play" @click="tryIt">Run now</Button>
      <Button size="sm" variant="solid" tone="accent" :disabled="!isDirty || isBehind" :loading="isSaving" @click="save">Save</Button>
      <Menu :items="menuItems" align="end"><IconButton :icon="Ellipsis" label="More" size="sm" /></Menu>
    </header>

    <PausedBar />
    <div
      v-if="isBehind"
      role="alert"
      class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-warning/10 px-3 py-1.5 text-sm text-warning"
    >
      <span>This flow was changed somewhere else since you began.</span>
      <Button v-if="comparedWith !== 'stored'" size="sm" variant="ghost" @click="comparedWith = 'stored'">Compare</Button>
      <Button size="sm" variant="ghost" @click="settle(keepMine)">Go on with mine</Button>
      <Button size="sm" variant="ghost" @click="settle(takeTheirs)">Take what is there</Button>
    </div>
    <p v-else-if="failure" role="alert" class="shrink-0 border-b border-line bg-danger/10 px-3 py-1.5 text-sm text-danger">
      It wasn't saved. {{ failure.message }}
    </p>
    <div
      v-if="isOutdated && !comparedWith"
      class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-info/10 px-3 py-1.5 text-sm text-info"
    >
      <span>The app ships a newer version than the one you began with.</span>
      <Button size="sm" variant="ghost" tone="accent" @click="comparedWith = 'shipped'">Compare</Button>
    </div>

    <FlowChanges
      v-if="comparedWith && compared"
      class="min-h-0 flex-1"
      :before="compared"
      :words="comparedWith === 'shipped' ? 'Beside what the app ships now' : 'Beside what is stored now'"
    >
      <Button size="sm" @click="comparedWith = undefined">Back to the steps</Button>
    </FlowChanges>
    <div v-else class="@container min-h-0 flex-1 overflow-y-auto">
      <div class="flex min-h-full flex-col @4xl:h-full @4xl:flex-row">
        <div class="flex h-[55vh] min-w-0 shrink-0 flex-col @4xl:h-full @4xl:flex-1">
          <RunBar v-if="ran" :run="ran" @open="emit('open-run', ran.id)" @close="shown = undefined" />
          <FlowColumn class="flex-1" />
        </div>
        <aside
          class="shrink-0 border-t border-line @4xl:w-80 @4xl:overflow-y-auto @4xl:border-l @4xl:border-t-0 @5xl:w-96"
          :aria-label="chosen === undefined ? 'About the flow' : 'About what is chosen'"
        >
          <StepPanel v-if="chosen !== undefined" :id="chosen" :key="chosen" v-model:side="side" />
          <FlowPanel v-else :id="id" :shown="shown" @show="show" />
        </aside>
      </div>
    </div>
    <RunNow ref="runner" :flow="id" @run="runNow" />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue';
import { notify, usePlace } from '@apackdev/sdk/fe';
import { isEqual } from '@apackdev/sdk/utils/pure';
import Button from '@apackdev/ui/design/Button';
import EmptyState from '@apackdev/ui/design/EmptyState';
import IconButton from '@apackdev/ui/design/IconButton';
import Menu, { type MenuItem } from '@apackdev/ui/design/Menu';
import Switch from '@apackdev/ui/design/Switch';
import TextField from '@apackdev/ui/design/TextField';
import { Copy, Download, Ellipsis, GitCompare, Hash, Play, Redo2, Square, Undo2 } from 'lucide-vue-next';
import { removalItem } from '#features/scripts/shared/ask-to-remove.ts';
import OriginBadge from '#features/scripts/shared/OriginBadge.vue';
import { usePageKeys } from '#features/scripts/shared/page-keys.ts';
import { useFeature } from '#features/scripts/window.ts';
import { findStep } from '../../model/document.ts';
import { documentOf } from '../../model/items.ts';
import { stepRuns } from '../../model/run-tree.ts';
import { FlowIcon } from '../icons.ts';
import PausedBar from '../PausedBar.vue';
import { useFlowActions } from '../use-flow-actions.ts';
import FlowChanges from './FlowChanges.vue';
import FlowColumn from './FlowColumn.vue';
import FlowPanel from './FlowPanel.vue';
import RunBar from './RunBar.vue';
import RunNow from './RunNow.vue';
import StepPanel from './StepPanel.vue';
import { provideEditor } from './use-editor.ts';
import { useFlowDraft } from './use-flow-draft.ts';

/** One flow: what starts it and its steps as cards, what is asked about each beside them, and how it goes when it is run */
const props = defineProps<{
  id: string;
  /** It was made a moment ago, so its name is what a person writes first */
  isNew: boolean;
}>();
const emit = defineEmits<{ 'open': [id: string]; 'open-run': [id: string]; 'close': [] }>();

const { view, run } = useFeature('flows');
const actions = useFlowActions();
const stored = view.byId(() => ({ id: props.id }));
const catalog = view.catalog();
usePlace().breadcrumbs(() => [{ label: stored.data?.label }]);

const { document, edit, undo, redo, canUndo, canRedo, isDirty, isSaving, failure, isBehind, takeTheirs, keepMine, ...draft } = useFlowDraft(
  () => stored.data,
  run.save,
);

// ── The run that the cards show ──
const shown = ref<string>();
const tree = view.run(() => (shown.value === undefined ? undefined : { id: shown.value }));
const ran = computed(() => (shown.value === undefined ? undefined : (tree.data ?? undefined)));

const { chosen, choose, goTo, focusFirst } = provideEditor({
  document: () => document.value,
  catalog: () => catalog.data,
  edit,
  runs: () => ran.value && stepRuns(ran.value),
});

/** What is seen of the chosen step while a run is shown */
const side = ref<'form' | 'result'>('form');
function show(id: string) {
  shown.value = id;
  side.value = 'result';
}

const runner = useTemplateRef('runner');
const tryIt = () => runner.value?.start(chosen.value && (findStep(document.value!, chosen.value)?.trigger.id ?? chosen.value));
async function runNow(trigger: string, payload: unknown) {
  // As it is on the screen, saved or not
  const started = await run.runNow({ flow: { id: props.id, ...document.value! }, trigger, payload });
  if (started.ok) show(started.value);
  else notify({ kind: 'error', title: 'It could not be run', text: started.failure.message });
}

// ── What is stored, and what is on the screen ──
const name = useTemplateRef('name');
async function save() {
  if (document.value?.label.trim() === '') return name.value?.focus();
  await draft.save();
}

async function turn(isOn: boolean) {
  // What starts by itself from now on is what the person sees
  if (isOn && isDirty.value) await save();
  if (isOn && isDirty.value) return;
  await actions.setEnabled([props.id], isOn);
}

const comparedWith = ref<'shipped' | 'stored'>();
const compared = computed(() => (comparedWith.value === 'shipped' ? stored.data?.shipped : (stored.data ?? undefined)));
function settle(how: () => void) {
  how();
  comparedWith.value = undefined;
}
/** What the pack ships now isn't what the user began with */
const isOutdated = computed(() => {
  const { shipped, startedFrom } = stored.data ?? {};
  return shipped !== undefined && startedFrom !== undefined && !isEqual(documentOf(shipped), startedFrom);
});

// ── The page ──
const editor = useTemplateRef<HTMLElement>('editor');
watch(
  () => document.value !== undefined && catalog.data !== undefined,
  async (isReady) => {
    if (!isReady) return;
    const first = document.value?.triggers[0]?.id;
    if (props.isNew) choose(first);
    await nextTick();
    if (!props.isNew) return focusFirst() || editor.value?.focus();
    name.value?.focus();
    name.value?.select();
  },
  { immediate: true },
);

/** A field undoes what was typed in it by itself */
const TYPED_IN = 'textarea, [contenteditable="true"], [role="textbox"], input:not([type="checkbox"], [type="radio"], [type="range"])';
const unlessTyping = (act: () => void) => () => {
  if (window.document.activeElement?.matches(TYPED_IN)) return false;
  act();
  // What had the focus may be gone with what was undone
  void nextTick(() => {
    if (window.document.activeElement !== window.document.body) return;
    if (chosen.value === undefined) editor.value?.focus();
    else void goTo(chosen.value);
  });
  return true;
};
usePageKeys(editor, {
  'cmd+s': () => void save(),
  'cmd+enter': () => void tryIt(),
  'cmd+z': unlessTyping(undo),
  'cmd+shift+z': unlessTyping(redo),
});

const menuItems = (): MenuItem[] => {
  const about = stored.data;
  const removal = about && removalItem([about], () => void remove());
  return [
    { label: 'Duplicate', icon: Copy, run: () => void duplicate() },
    { label: 'Export…', icon: Download, run: () => void actions.exportThese([props.id]) },
    { label: 'Copy its id', icon: Hash, run: () => void copyId() },
    ...(removal ? [{ separator: true } as const, removal] : []),
  ];
};

async function duplicate() {
  const copied = await actions.duplicate(props.id);
  if (copied !== undefined) emit('open', copied);
}

async function copyId() {
  await navigator.clipboard.writeText(props.id);
  notify({ kind: 'success', title: 'Copied', text: props.id });
}

async function remove() {
  const about = stored.data;
  if (!about || !(await actions.remove([about]))) return;
  takeTheirs();
  comparedWith.value = undefined;
  if (about.origin === 'own') emit('close');
}
</script>
