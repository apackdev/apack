<template>
  <input
    ref="field"
    v-model="text"
    type="text"
    :aria-label="label"
    :aria-invalid="problem ? true : undefined"
    :title="problem"
    spellcheck="false"
    class="h-5 min-w-0 flex-1 rounded border bg-surface px-1 text-sm text-fg outline-none"
    :class="problem ? 'border-danger' : 'border-accent'"
    @keydown.stop="onKey"
    @input="problem = undefined"
    @focus="isOver = false"
    @blur="end(true)"
    @click.stop
    @dblclick.stop
    @pointerdown.stop
  />
</template>

<script setup lang="ts">
import { onMounted, ref, useTemplateRef } from 'vue';

/** A name edited where it is written: Enter and leaving it keep what was typed, Escape and an empty name keep the old one */
const props = defineProps<{
  name: string;
  label: string;
  /** Why a name can't be used, in which case Enter doesn't take it */
  validate?: (name: string) => string | undefined;
  /** It is a file's, which is most often given another name and the same extension */
  isFileName?: boolean;
}>();
const emit = defineEmits<{
  rename: [name: string];
  /** It is over, with a new name or not. `byKey` when the focus, which was here, has nowhere to be */
  end: [byKey: boolean];
}>();

const field = useTemplateRef<HTMLInputElement>('field');
const text = ref(props.name);
const problem = ref<string>();
// Taking the field away takes the focus from it, which is told as leaving it once more
let isOver = false;

onMounted(() => {
  const input = field.value;
  if (!input) return;
  input.focus();
  const extension = props.isFileName ? /.\.[a-z][a-z0-9]{0,7}$/i.exec(props.name) : null;
  input.setSelectionRange(0, extension ? extension.index + 1 : props.name.length);
});

function end(isKept: boolean, byKey = false) {
  if (isOver) return;
  const name = text.value.trim();
  const isNew = isKept && name !== '' && name !== props.name;
  problem.value = isNew ? props.validate?.(name) : undefined;
  if (problem.value && byKey) return;
  isOver = true;
  if (isNew && !problem.value) emit('rename', name);
  emit('end', byKey);
}

function onKey(event: KeyboardEvent) {
  if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
  event.preventDefault();
  end(event.key === 'Enter', true);
}
</script>
