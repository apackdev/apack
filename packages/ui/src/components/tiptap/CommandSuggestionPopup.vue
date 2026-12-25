<template>
  <SuggestionList
    v-if="suggestion.active && !suggestion.selectedCommand"
    :editor="editor"
    :at="COMMAND_TRIGGER_POS"
    :items="items"
    label="Commands"
    none="No matching commands"
    @choose="choose"
    @close="close"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { Editor } from '@tiptap/core';
import { useExtensionState } from './composables/useExtensionState.ts';
import { closeCommands, commandSuggestionKey, COMMAND_TRIGGER_POS, type SlashCommand } from './extensions/command-suggestion.ts';
import SuggestionList from './SuggestionList.vue';

/** The commands a message can begin with, once it begins with a `/` */
const props = defineProps<{ editor: Editor; commands: readonly SlashCommand[] }>();

const suggestion = useExtensionState(props.editor, commandSuggestionKey);
const items = computed(() => {
  const typed = suggestion.value.query.toLowerCase();
  return props.commands
    .filter(({ name }) => name.toLowerCase().includes(typed))
    .map((command) => ({ id: command.name, label: `/${command.name}`, description: command.description, command }));
});

function choose({ command }: { command: SlashCommand }) {
  const end = COMMAND_TRIGGER_POS + '/'.length + suggestion.value.query.length;
  const tr = props.editor.state.tr.insertText(`/${command.name} `, COMMAND_TRIGGER_POS, end);
  props.editor.view.dispatch(tr.setMeta(commandSuggestionKey, { query: '', selectedCommand: command }));
}

function close() {
  props.editor.view.dispatch(closeCommands(props.editor.state));
}
</script>
