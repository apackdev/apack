<template>
  <Popover v-model:open="isOpen" label="Text and background color" align="end" content-class="gap-1.5 p-1.5">
    <template #trigger>
      <Button variant="ghost" class="!px-2" aria-label="Text and background color">
        <span class="text-base font-semibold leading-none" :style="{ color: colorOfText }">A</span>
        <ChevronDown :size="12" class="shrink-0 text-fg-subtle" aria-hidden="true" />
      </Button>
    </template>

    <div v-for="{ name, choices } in rows" :key="name" role="group" :aria-label="name">
      <h3 class="px-1.5 pb-0.5 text-xs text-fg-subtle" aria-hidden="true">{{ name }}</h3>
      <div class="flex gap-px">
        <IconButton
          v-for="{ label, sample, isChosen, choose } in choices"
          :key="label"
          :icon="sample"
          :label="label"
          :pressed="isChosen()"
          @click="closeAnd(choose)"
        />
      </div>
    </div>
  </Popover>
</template>

<script setup lang="ts">
import { computed, h, nextTick, ref, type FunctionalComponent } from 'vue';
import type { Editor } from '@tiptap/vue-3';
import { ChevronDown } from 'lucide-vue-next';
import Button from '../../../design/Button.vue';
import IconButton from '../../../design/IconButton.vue';
import Popover from '../../../design/Popover.vue';
import { onEditor } from '../internal/on-editor.ts';

const props = defineProps<{ editor: Editor }>();

const isOpen = ref(false);
// What it is about has changed, by typing over it say, and the bar it is in may be gone
onEditor(props.editor, 'selectionUpdate', () => (isOpen.value = false));

/** The colors a document may name. What is stored is the token, so a text keeps its contrast in both themes */
const COLORS = Object.entries({ Red: 5, Orange: 2, Yellow: 7, Green: 4, Blue: 1, Purple: 3, Pink: 8, Gray: 9 });

/** A letter as the choice makes it look */
const letter =
  (style: { color?: string; background?: string }): FunctionalComponent =>
  () =>
    h('span', { class: 'flex h-5 w-5 items-center justify-center rounded text-base font-semibold text-fg', style }, 'A');

const colorOfText = computed((): string | undefined => props.editor.getAttributes('textColor').color ?? undefined);

const command = () => props.editor.chain().focus();
const rows = [
  {
    name: 'Text',
    choices: [
      {
        label: 'Default text',
        sample: letter({}),
        isChosen: () => !colorOfText.value,
        choose: () => command().unsetMark('textColor').run(),
      },
      ...COLORS.map(([name, tag]) => {
        const color = `rgb(var(--tag-${tag}))`;
        return {
          label: `${name} text`,
          sample: letter({ color }),
          isChosen: () => colorOfText.value === color,
          choose: () => command().setMark('textColor', { color }).run(),
        };
      }),
    ],
  },
  {
    name: 'Background',
    choices: [
      {
        label: 'No background',
        sample: letter({}),
        isChosen: () => !props.editor.isActive('highlight'),
        choose: () => command().unsetHighlight().run(),
      },
      ...COLORS.map(([name, tag]) => {
        const color = `rgb(var(--tag-${tag}) / 0.25)`;
        return {
          label: `${name} background`,
          sample: letter({ background: color }),
          isChosen: () => props.editor.isActive('highlight', { color }),
          choose: () => command().setHighlight({ color }).run(),
        };
      }),
    ],
  },
];

/** Closed, it gives the focus back to its button first, and the text takes it from there */
async function closeAnd(choose: () => void) {
  isOpen.value = false;
  await nextTick();
  choose();
}
</script>
