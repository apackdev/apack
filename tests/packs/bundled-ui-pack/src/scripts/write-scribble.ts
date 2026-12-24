import { defineAction, id, text } from '@apackdev/sdk/define';

export const writeScribble = defineAction({
  id: 'write-scribble',
  label: 'Write a scribble',
  params: { title: text({ label: 'Title' }), body: text({ label: 'Text', default: '', multiline: true }) },
  output: { scribble: id('Scribble') },
  run: ({ params, services }) => ({ scribble: services.scribbles.write(params.title, params.body) }),
});
