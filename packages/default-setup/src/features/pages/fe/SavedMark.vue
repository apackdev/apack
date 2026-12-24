<template>
  <span v-if="failure" role="alert" class="flex min-w-0 items-center gap-1.5 text-xs text-danger">
    <span class="truncate">Couldn't save: {{ failure.message }}</span>
    <Button size="sm" @click="again">Try again</Button>
  </span>
  <span v-else-if="wasTyped" class="text-xs text-fg-subtle">{{ isSaved ? 'Saved' : waitsForChoice ? 'Not saved' : 'Saving…' }}</span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import Button from '@apackdev/ui/design/Button';
import type { SavedText } from './saved-text.ts';

const props = defineProps<{ texts: readonly SavedText[] }>();

const isSaved = computed(() => props.texts.every((text) => text.isSaved));
/** Nothing is said before something was typed */
const wasTyped = ref(false);
watch(isSaved, (saved) => {
  if (!saved) wasTyped.value = true;
});

/** Others changed the same lines: a notice asks what to do, and nothing is saved before that is answered */
const waitsForChoice = computed(() => props.texts.some((text) => text.theirs !== undefined));
const failed = computed(() => props.texts.filter((text) => text.failure && text.theirs === undefined));
const failure = computed(() => failed.value[0]?.failure);
const again = () => {
  for (const text of failed.value) text.save();
};
</script>
