import { defineBlocks } from '@apackdev/sdk/define';

export const blocks = defineBlocks({
  prompt: { fe: './display/PromptBlock.vue' },
  note: { fe: './display/NoteBlock.vue' },
  markdown: { fe: './display/MarkdownBlock.vue' },
  'tool-activity': { fe: './display/ToolActivityBlock.vue' },
  thinking: { fe: './display/ThinkingBlock.vue' },
  'tool-input': { fe: './display/ToolInputBlock.vue' },
  'context-usage': { fe: './display/ContextUsageBlock.vue' },
  'session-list': { fe: './display/SessionListBlock.vue' },
  toggles: { kind: 'input', fe: './display/TogglesBlock.vue' },
  request: { kind: 'input', fe: './input/RequestInput.vue' },
  'file-picker': { kind: 'input', fe: './input/FilePickerInput.vue' },
  choice: { kind: 'input', fe: './input/ChoiceInput.vue' },
  text: { kind: 'input', fe: './input/TextInput.vue' },
  approval: { kind: 'input', fe: './input/ApprovalButtons.vue' },
  question: { kind: 'input', fe: './input/QuestionInput.vue' },
  'project-select': { kind: 'input', fe: './input/ProjectSelectInput.vue' },
});
