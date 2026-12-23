<template>
  <span
    ><template v-for="(part, index) in parts" :key="index"
      ><mark v-if="part.isMatch" class="rounded-sm bg-warning/30 text-inherit">{{ part.text }}</mark
      ><template v-else>{{ part.text }}</template></template
    ></span
  >
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  text: string;
  /** What was searched for. Each of its words is marked wherever it is, capital letters or not */
  query?: string;
  /** The parts to mark, each from one position up to another, for a search that says itself where it matched */
  ranges?: readonly (readonly [from: number, to: number])[];
}>();

const matches = computed((): readonly (readonly [number, number])[] => {
  if (props.ranges) return props.ranges;
  const words = props.query?.trim().split(/\s+/).filter(Boolean) ?? [];
  if (words.length === 0) return [];
  // The longest first, so `note` is marked whole where `no` is searched for too
  const pattern = words.sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return Array.from(props.text.matchAll(new RegExp(pattern.join('|'), 'gi')), (match) => [match.index, match.index + match[0].length]);
});

const parts = computed(() => {
  const found: { text: string; isMatch: boolean }[] = [];
  let at = 0;
  for (const [from, to] of matches.value) {
    if (from > at) found.push({ text: props.text.slice(at, from), isMatch: false });
    found.push({ text: props.text.slice(Math.max(from, at), to), isMatch: true });
    at = Math.max(at, to);
  }
  if (at < props.text.length) found.push({ text: props.text.slice(at), isMatch: false });
  return found;
});
</script>
