import { defineStep, text } from '@apackdev/sdk/define';

export const __CAMEL__Step = defineStep({
  label: '__LABEL__',
  icon: 'Box',
  // Its form is drawn from these
  params: { text: text({ label: 'Text' }) },
  // What it returns is there for the steps after it
  run: ({ params }) => ({ text: params.text }),
});
