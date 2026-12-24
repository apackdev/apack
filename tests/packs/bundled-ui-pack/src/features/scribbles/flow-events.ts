import { id, object, text } from '@apackdev/sdk/define';

/** What a flow can start on here, each with what it is handed as `$.event` */
export const flowEvents = {
  'scribble.saved': object({ scribble: id('Scribble'), title: text() }, { label: 'A scribble was saved' }),
};
