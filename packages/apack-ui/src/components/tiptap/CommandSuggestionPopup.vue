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
import type { PackCommand } from '@apackdev/sdk/commands';
import { useCommandItems } from './composables/useCommandItems.ts';
import { useExtensionState } from './composables/useExtensionState.ts';
import { closeCommands, commandSuggestionKey, COMMAND_TRIGGER_POS } from './extensions/command-suggestion.ts';
import SuggestionList from './SuggestionList.vue';

/** The commands a message can begin with, once it begins with a `/` */
const props = defineProps<{ editor: Editor }>();

const suggestion = useExtensionState(props.editor, commandSuggestionKey);
const { commands } = useCommandItems(computed(() => suggestion.value.query));
const items = computed(() => commands.value.map((command) => ({ id: command.name, label: `/${command.name}`, command })));

function choose({ command }: { command: PackCommand }) {
  const end = COMMAND_TRIGGER_POS + '/'.length + suggestion.value.query.length;
  const tr = props.editor.state.tr.insertText(`/${command.name} `, COMMAND_TRIGGER_POS, end);
  props.editor.view.dispatch(tr.setMeta(commandSuggestionKey, { query: '', selectedCommand: command }));
}

function close() {
  props.editor.view.dispatch(closeCommands(props.editor.state));
}
</script>
