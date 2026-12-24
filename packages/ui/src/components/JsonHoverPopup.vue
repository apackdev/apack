<template>
  <HoverCardRoot :open-delay="300" :close-delay="100">
    <!-- What the pointer rests on, or Tab reaches -->
    <HoverCardTrigger as-child :tabindex="value == null ? undefined : 0"><slot /></HoverCardTrigger>
    <HoverCardPortal>
      <HoverCardContent
        v-if="value != null"
        side="top"
        align="start"
        :side-offset="4"
        class="z-popover overflow-hidden rounded-lg border border-line-strong bg-overlay shadow-popover"
        :class="width === 'trigger' ? 'w-[var(--reka-hover-card-trigger-width)] min-w-80' : 'w-[36rem] max-w-[90vw]'"
        @pointer-down-outside.prevent
      >
        <header class="flex h-8 items-center gap-2 border-b border-line pl-3 pr-1 text-xs">
          <span class="truncate font-medium text-fg">{{ name }}</span>
          <span class="ml-auto shrink-0 text-fg-subtle">{{ size }}</span>
          <CopyButton :text="text" />
        </header>
        <div :style="{ height }">
          <CodeEditor :value="text" :language="json ? 'json' : 'plaintext'" readonly :label="name" />
        </div>
      </HoverCardContent>
    </HoverCardPortal>
  </HoverCardRoot>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { HoverCardContent, HoverCardPortal, HoverCardRoot, HoverCardTrigger } from 'reka-ui';
import CodeEditor from '../design/CodeEditor.vue';
import CopyButton from '../design/CopyButton.vue';
import { formatCount } from '../format.ts';
import { jsonOf } from '../utils/internal/json-detection.ts';

/** Shows the whole of a value beside the line that stands for it: JSON set out, any other as text */
const props = defineProps<{
  /** Nothing opens while there is none */
  value: unknown;
  label?: string;
  /** As wide as the line it opens from, or wide enough for code */
  width?: 'fixed' | 'trigger';
}>();

const json = computed(() => jsonOf(props.value));
const text = computed(() => (json.value ? JSON.stringify(json.value, null, 2) : String(props.value ?? '')));

const name = computed(() => props.label || (json.value ? 'JSON' : 'Text'));
const size = computed(() => {
  if (Array.isArray(json.value)) return formatCount(json.value.length, 'item');
  if (json.value) return formatCount(Object.keys(json.value).length, 'property', 'properties');
  return formatCount(text.value.length, 'character');
});

/** The editor has no height of its own: its lines, up to where it scrolls */
const height = computed(() => `${Math.min(300, text.value.split('\n').length * 20 + 24)}px`);
</script>
