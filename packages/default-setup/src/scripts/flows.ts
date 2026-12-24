// Actions a flow tells with: the person, or other flows.
import { defineAction, json, optional, text } from '@apackdev/sdk/define';

const category = 'Flows';

export const notify = defineAction({
  id: 'notify',
  label: 'Notify',
  description: 'Puts something in the list of what needs you, until you have looked at the run that said it',
  category,
  params: { title: text({ label: 'Title' }), text: optional(text({ label: 'Text', multiline: true })) },
  run({ params, services }) {
    services.flows.notify(params.title, params.text);
  },
});

export const sendEvent = defineAction({
  id: 'send-event',
  label: 'Send an event',
  description: 'Starts every flow that begins with this event, and waits for none of them',
  category,
  params: {
    name: text({ label: 'Event', help: 'One that the app sends, or a name of your own', placeholder: 'report.ready' }),
    payload: json<Record<string, unknown>>({ label: 'What it carries', help: 'Read there as $.event: { "title": "…" }', default: {} }),
    flow: optional(text({ label: 'Only this flow', help: 'By its id. $.flow.id is this one' })),
  },
  run({ params, services }) {
    services.flows.emit(params.name, params.payload, { flow: params.flow });
  },
});
