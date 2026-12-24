import { defineAction, text } from '@apackdev/sdk/define';

export const __CAMEL__ = defineAction({
  id: '__NAME__',
  label: '__LABEL__',
  category: '__CATEGORY__',
  // The form of a step that runs it is drawn from these
  params: { name: text({ label: 'Name', default: 'world' }) },
  // The user can change this text in the app, so it uses only what is in its brackets: `params`, `services`, `signal`,
  // `progress` and `log`. What it returns is there for the steps after it
  run({ params }) {
    return { greeting: `Hello, ${params.name}` };
  },
});
