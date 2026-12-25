<template>
  <Example of="CodeEditor"><CodeEditor v-model:value="code" class="h-40 w-full" language="typescript" label="Script" /></Example>
  <Example of="DiffEditor, inline">
    <DiffEditor class="h-40 w-full" inline readonly language="typescript" :original="BEFORE" :modified="code" />
  </Example>
  <Example of="DiffEditor" wide>
    <DiffEditor class="h-40 w-full" readonly language="typescript" :original="BEFORE" :modified="code" />
  </Example>
  <Example of="TiptapEditor" stacked>
    <TiptapEditor v-model="message" mode="input" variant="chat" placeholder="Write something" label="Message" />
    <TiptapEditor v-model="page" mode="editor" label="Page" />
    <TiptapEditor :model-value="page" mode="viewer" label="Page, to read" />
  </Example>
  <Example of="DataRenderer"><DataRenderer class="w-full" :data="DATA" /></Example>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import DataRenderer from '@apackdev/ui/components/DataRenderer';
import TiptapEditor from '@apackdev/ui/components/tiptap/TiptapEditor';
import CodeEditor from '@apackdev/ui/design/CodeEditor';
import DiffEditor from '@apackdev/ui/design/DiffEditor';
import Example from './Example.vue';

const BEFORE = `// Adds what is left to do
export function open(tasks: Task[]) {
  return tasks.filter((task) => !task.isDone);
}
`;
const code = ref(`// What is left to do, the most urgent first
export function open(tasks: Task[]) {
  const left = tasks.filter((task) => !task.isDone);
  return left.toSorted((a, b) => a.due - b.due);
}
`);
const message = ref('');
const page = ref('# Groceries\n\n- Carrots\n- **Two** onions\n\n> Not on a Monday\n\n```ts\nconst list = [];\n```\n');
const DATA = {
  name: 'Groceries',
  count: 3,
  isDone: false,
  due: null,
  items: [
    { name: 'Carrots', price: 1.2 },
    { name: 'Onions', price: 0.8 },
  ],
};
</script>
