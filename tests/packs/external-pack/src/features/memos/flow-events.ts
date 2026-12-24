import { object, text } from '@apackdev/sdk/define';

export const flowEvents = {
  'memo.added': object({ text: text({ label: 'Text' }) }, { label: 'A memo was added' }),
};
