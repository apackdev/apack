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
import { usePluginState } from './composables/usePluginState.ts';
import { commandSuggestionKey, COMMAND_TRIGGER_POS } from './extensions/command-suggestion.ts';
import SuggestionList from './SuggestionList.vue';

/** The commands a message can begin with, once it begins with a `/` */
const props = defineProps<{ editor: Editor }>();

const suggestion = usePluginState(props.editor, commandSuggestionKey);
const { commands } = useCommandItems(computed(() => suggestion.value.query));
const items = computed(() => commands.value.map((command) => ({ id: command.name, label: `/${command.name}`, command })));

function choose({ command }: { command: PackCommand }) {
  const { state, view } = props.editor;
  const tr = state.tr.insertText(`/${command.name} `, COMMAND_TRIGGER_POS, state.selection.head);
  view.dispatch(tr.setMeta(commandSuggestionKey, { active: true, query: '', selectedCommand: command }));
}

/** Escape leaves what was typed, as text like any other */
function close(by: 'escape' | 'press') {
  const { tr, selection } = props.editor.state;
  if (by === 'press') tr.delete(COMMAND_TRIGGER_POS, selection.head);
  props.editor.view.dispatch(tr.setMeta(commandSuggestionKey, { deactivate: true }));
}
</script>
