<template>
  <ContextMenu ref="menu" :items="menuItems" :label="`Actions for ${name}`">
    <div
      class="w-60 border bg-raised transition-colors duration-fast"
      :class="[
        step ? 'rounded-lg' : 'rounded-2xl',
        isChosen ? 'border-accent' : problems ? 'border-warning/60' : 'border-line-strong',
        dragged === id && 'opacity-40',
      ]"
    >
      <RowButton
        :id="cardId(id)"
        :tabindex="isStop ? 0 : -1"
        :current="isChosen"
        :aria-keyshortcuts="moveShortcuts"
        :draggable="step !== undefined"
        class="!rounded-[inherit] scroll-m-6 px-3 py-2"
        @click="choose(id)"
        @keydown="onKey"
        @dragstart="lift"
        @dragend="dragged = undefined"
      >
        <template #icon>
          <component :is="icon" :size="15" class="shrink-0" :class="step ? 'text-fg-muted' : 'text-accent'" aria-hidden="true" />
        </template>
        <span class="text-fg">{{ name }}</span>
        <span v-if="detail" class="block truncate text-xs text-fg-subtle">{{ detail }}</span>
        <span v-if="run && said" class="block truncate text-xs" :class="run.error ? 'text-danger' : 'text-fg-muted'">{{ said }}</span>
        <template #after>
          <span v-if="run?.completedAt" class="tabular-nums">{{ formatDuration(run.completedAt - run.startedAt) }}</span>
          <RunState v-if="run" :status="run.status" />
          <Tooltip v-else-if="problems" :text="problems">
            <span role="img" :aria-label="problems">
              <TriangleAlert :size="14" class="text-warning" aria-hidden="true" />
            </span>
          </Tooltip>
        </template>
      </RowButton>
    </div>
  </ContextMenu>
</template>

<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import type { FlowStep, FlowTrigger } from '@apackdev/sdk/define';
import { shortcutOf } from '@apackdev/sdk/utils/pure';
import ContextMenu from '@apackdev/ui/design/ContextMenu';
import RowButton from '@apackdev/ui/design/RowButton';
import Tooltip from '@apackdev/ui/design/Tooltip';
import { formatDuration } from '@apackdev/ui/format';
import { TriangleAlert } from 'lucide-vue-next';
import { cardBeside, detailOf } from '../../model/cards.ts';
import { keptOf, splitAnswer } from '../../model/run-tree.ts';
import { inShort } from '../../model/values.ts';
import { iconOfStep, iconOfTrigger } from '../icons.ts';
import RunState from '../RunState.vue';
import { cardMenu } from './card-menu.ts';
import { useEditor } from './use-editor.ts';

/** A trigger or a step in the flow, and while a run is shown what became of it. The arrows go from one to the next */
const props = defineProps<{ trigger?: FlowTrigger; step?: FlowStep }>();

const editor = useEditor();
const { document, catalog, chosen, dragged, runs, cardId, moveShortcuts, choose, goTo, goToForm, remove, duplicate, onMoveKey } = editor;

const id = computed(() => (props.step ?? props.trigger)!.id);
const name = computed(() => editor.nameOf(id.value));
const icon = computed(() => (props.step ? iconOfStep(props.step) : iconOfTrigger(props.trigger!.on)));
const detail = computed(() => (props.step ? detailOf(catalog.value, props.step) : undefined));
/** What keeps it from working, each a sentence */
const problems = computed(() =>
  editor.problems.value
    .get(id.value)
    ?.map(({ text }) => text)
    .join('. '),
);

const isChosen = computed(() => chosen.value === id.value);
/** Tab stops at the chosen card alone, or at the first: the arrows go to the others */
const isStop = computed(() => (chosen.value ?? document.value.triggers[0]?.id) === id.value);

const run = computed(() => (props.step ? runs.value?.get(props.step.id) : undefined));
/** Why it failed, or what it is doing, or what it answered */
const said = computed(() => {
  if (!run.value) return undefined;
  const { status, error, progress } = run.value;
  return error ?? (status === 'active' ? progress : inShort(keptOf(splitAnswer(run.value).main)).slice(0, 200));
});

const menu = useTemplateRef('menu');
const menuItems = () => cardMenu(editor, id.value);

function onKey(event: KeyboardEvent) {
  onMoveKey(event, id.value);
  if (event.defaultPrevented) return;
  const pressed = shortcutOf(event);
  switch (pressed) {
    case 'up':
    case 'down':
    case 'left':
    case 'right': {
      const beside = cardBeside(document.value, id.value, pressed);
      if (beside !== undefined) void goTo(beside);
      break;
    }
    case 'enter':
      void goToForm(id.value);
      break;
    case 'escape':
      choose(undefined);
      break;
    case 'delete':
    case 'backspace':
      remove(id.value);
      break;
    case 'cmd+d':
      duplicate(id.value);
      break;
    case 'shift+f10':
      menu.value?.openOn(event.currentTarget as Element);
      break;
    default:
      return;
  }
  event.preventDefault();
}

function lift(event: DragEvent) {
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer?.setData('text/plain', name.value);
  dragged.value = id.value;
}
</script>
