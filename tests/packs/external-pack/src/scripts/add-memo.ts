import { defineAction, text } from '@apackdev/sdk/define';

export const addMemo = defineAction({
  id: 'add-memo',
  label: 'Add a memo',
  description: 'Stores a memo with the given text',
  category: 'Memos',
  params: { text: text({ label: 'Text' }) },
  run({ params, services }) {
    return { memoId: services.memoStamp.write(params.text).id };
  },
});
