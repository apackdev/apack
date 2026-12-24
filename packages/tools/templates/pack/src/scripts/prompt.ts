import { definePrompt, text } from '@apackdev/sdk/define';

export const __CAMEL__ = definePrompt({
  id: '__NAME__',
  label: '__LABEL__',
  category: '__CATEGORY__',
  // The form of a step that asks it is drawn from these
  params: { text: text({ label: 'Text', multiline: true }) },
  // The user can change this text in the app, so it uses only what is in its brackets
  run({ params }) {
    return `Say this in one sentence:\n\n${params.text}`;
  },
});
