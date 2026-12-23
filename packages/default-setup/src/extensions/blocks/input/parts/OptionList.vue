<template>
  <div
    :role="multiple ? 'group' : 'radiogroup'"
    :aria-label="label"
    class="rounded-lg border border-line bg-surface p-1"
    :class="compact ? 'max-h-40 overflow-y-auto' : 'overflow-hidden'"
  >
    <RowButton
      v-for="(option, index) in options"
      :key="option.id"
      :role="multiple ? 'checkbox' : 'radio'"
      :aria-label="option.label"
      :aria-describedby="option.description && `${id}-${index}`"
      :aria-checked="isChosen(option.id)"
      :tabindex="index === entry ? 0 : -1"
      :disabled="disabled"
      :class="isChosen(option.id) && 'bg-selected'"
      @focus="entry = index"
      @keydown="moveFocus"
      @click="$emit('choose', option.id)"
    >
      <template #icon>
        <component
          :is="MARKS[multiple ? 'several' : 'one'][isChosen(option.id) ? 'chosen' : 'open']"
          :size="16"
          class="shrink-0"
          :class="isChosen(option.id) ? 'text-accent' : 'text-fg-subtle'"
          aria-hidden="true"
        />
      </template>
      <span :class="compact ? 'flex min-w-0 items-baseline gap-2' : 'block whitespace-normal'">
        <span class="text-fg" :class="compact ? 'truncate' : 'block'">{{ option.label }}</span>
        <span
          v-if="option.description"
          :id="`${id}-${index}`"
          class="text-xs text-fg-muted"
          :class="compact ? 'min-w-0 flex-1 truncate' : 'block'"
          >{{ option.description }}</span
        >
      </span>
    </RowButton>
  </div>
</template>

<script setup lang="ts">
import { ref, useId } from 'vue';
import { Circle, CircleDot, Square, SquareCheck } from 'lucide-vue-next';
import RowButton from '@apackdev/ui/design/RowButton';

/** What may be chosen, one or several. What a press does to what is chosen is up to who shows it */
const { options, selected } = defineProps<{
  /** What is chosen here, for a screen reader */
  label: string;
  options: ReadonlyArray<{ id: string; label: string; description?: string }>;
  selected: readonly string[];
  multiple?: boolean;
  /** For many of them: each on one line, in a list that scrolls */
  compact?: boolean;
  disabled?: boolean;
}>();
defineEmits<{ choose: [id: string] }>();

const id = useId();
const MARKS = { one: { open: Circle, chosen: CircleDot }, several: { open: Square, chosen: SquareCheck } };

const isChosen = (id: string) => selected.includes(id);

/** The options are one stop of the tab key, and the arrows go from one to the next: it stops where they were left */
const entry = ref(
  Math.max(
    0,
    options.findIndex(({ id }) => isChosen(id)),
  ),
);

/** The arrows only go there. What is chosen may be sent at once, so that takes a press */
function moveFocus(event: KeyboardEvent) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const option = event.currentTarget as HTMLElement;
  const all = [...option.parentElement!.children] as HTMLElement[];
  all.at((all.indexOf(option) + step) % all.length)!.focus();
}
</script>
