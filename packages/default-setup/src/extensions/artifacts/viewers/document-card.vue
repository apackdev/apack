<template>
  <section class="flex h-full min-h-20 max-w-3xl flex-col rounded-lg border border-line bg-surface">
    <header class="flex h-9 shrink-0 items-center gap-2 border-b border-line pl-3 pr-1.5">
      <component :is="icon" :size="14" class="shrink-0 text-fg-muted" aria-hidden="true" />
      <h3 class="truncate text-sm font-medium text-fg">{{ title }}</h3>
      <slot name="about" />
      <div class="ml-auto flex shrink-0 items-center gap-1.5 pl-2">
        <slot name="state" />
        <CopyButton :text="text" />
      </div>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <p v-if="!text" class="text-sm text-fg-subtle">{{ emptyText }}</p>
      <p v-else-if="plain" class="whitespace-pre-wrap break-words text-base text-fg">{{ text }}</p>
      <TiptapEditor v-else mode="viewer" variant="chat" :model-value="text" />
    </div>
  </section>
</template>

<script setup lang="ts">
import type { Component } from 'vue';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import CopyButton from '@apackdev/ui/design/CopyButton';

/** A text an artifact holds, under its title, to read and to copy */
defineProps<{
  icon: Component;
  title: string;
  text: string;
  /** Said in place of a text that holds nothing */
  emptyText: string;
  /** The text is shown as it is written; else it is Markdown */
  plain?: boolean;
}>();

defineSlots<{
  /** After the title: what else says which one it is */
  about?(): unknown;
  /** How it stands, at the end of the header */
  state?(): unknown;
}>();
</script>
