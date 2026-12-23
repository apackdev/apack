<template>
  <!-- It only listens to a card that is dragged over it -->
  <div
    role="presentation"
    class="relative flex h-10 w-60 shrink-0 items-center justify-center"
    @dragover="onDragOver"
    @dragleave="isOver = false"
    @drop.prevent="onDrop"
  >
    <span class="absolute left-1/2 top-0 w-px bg-line-strong" :class="isLast ? 'h-1/2' : 'h-full'" aria-hidden="true" />
    <Picker :label="label" :options="options" @pick="add(place, $event)">
      <IconButton
        :icon="Plus"
        :label="label"
        size="sm"
        variant="outline"
        :tabindex="isStop ? 0 : -1"
        class="!rounded-full bg-surface"
        :class="isOver ? 'text-accent ring-2 ring-accent' : takes && 'ring-1 ring-accent'"
      />
    </Picker>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import IconButton from '@apackdev/ui/design/IconButton';
import Picker from '@apackdev/ui/design/Picker';
import { Plus } from 'lucide-vue-next';
import { cardAbove, listName } from '../../model/cards.ts';
import { findStep, type StepPlace } from '../../model/document.ts';
import { useEditor } from './use-editor.ts';

/** The line from one card to the next, where a step is added or a dragged one let go */
const props = defineProps<{
  place: StepPlace;
  /** Nothing comes after it, so the line ends here */
  isLast?: boolean;
}>();

const { document, options, chosen, dragged, nameOf, add, canPut, put } = useEditor();

const above = computed(() => cardAbove(document.value, props.place));
const label = computed(() => {
  const { list, index } = props.place;
  const holder = 'step' in list && index === 0 ? findStep(document.value, list.step)?.step : undefined;
  return holder ? `Add a step to ${listName(holder, list)}` : `Add a step after ${nameOf(above.value!)}`;
});
/** Tab goes from the chosen card to the places right under it */
const isStop = computed(() => (chosen.value ?? document.value.triggers[0]?.id) === above.value);

const isOver = ref(false);
const takes = computed(() => dragged.value !== undefined && canPut(dragged.value, props.place));

function onDragOver(event: DragEvent) {
  if (!takes.value) return;
  event.preventDefault();
  isOver.value = true;
}

function onDrop() {
  isOver.value = false;
  if (dragged.value !== undefined && takes.value) put(dragged.value, props.place);
  dragged.value = undefined;
}
</script>
