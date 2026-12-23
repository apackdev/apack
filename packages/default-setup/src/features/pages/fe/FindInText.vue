<template>
  <TiptapSearchBar ref="bar" :editor="editor" />
</template>

<script setup lang="ts">
// Finds words in the text that is open. The page can be asked for it while this is there.
import { useTemplateRef } from 'vue';
import type { Editor } from '@tiptap/core';
import { usePageCommands } from '@apackdev/sdk/fe';
import TiptapSearchBar from '@apackdev/ui/components/tiptap/TiptapSearchBar';

defineProps<{ editor: Editor }>();

const bar = useTemplateRef<{ open(): void }>('bar');
usePageCommands({ find: () => bar.value?.open() });
</script>
