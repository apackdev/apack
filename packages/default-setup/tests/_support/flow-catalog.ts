import { list, number, object, optional, outputSchema, paramsSchema, text } from '@apackdev/sdk/define';
import type { FlowCatalog } from '#features/flows/model/catalog.ts';

/** What a spec's flows are built from, one of each kind and a second action that takes nothing */
export const catalog: FlowCatalog = {
  events: [
    {
      name: 'page.created',
      label: 'A page was created',
      payload: outputSchema({
        page: text({ help: 'Its id' }),
        title: text({ label: 'Title' }),
        by: object({ name: text() }),
        tags: list(text()),
      }),
    },
    { name: 'app.started', label: 'The app started', payload: outputSchema({}) },
  ],
  actions: [
    {
      id: 'my-pack/notify',
      label: 'Notify me',
      category: 'General',
      params: paramsSchema({ title: text(), text: optional(text()) }),
      output: outputSchema({ seen: number() }),
    },
    { id: 'Script-1', label: 'Mine', category: 'General', params: paramsSchema({}) },
  ],
  prompts: [
    {
      id: 'my-pack/summary',
      label: 'Summary',
      category: 'Writing',
      params: paramsSchema({ text: text({ label: 'What to read' }) }),
      output: outputSchema({ points: list(text()) }),
    },
  ],
  steps: [{ type: 'my-pack/wait', label: 'Wait', icon: 'Timer', params: paramsSchema({ seconds: number() }) }],
  flows: [{ id: 'Flow-2', label: 'Tidy up', triggers: [{ id: 'start', on: { event: 'flow.run' } }] }],
};
