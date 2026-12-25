// Actions a flow tells with: the person, or other flows.
import { defineAction, json, optional, text } from '@apackdev/sdk/define';

const category = 'Flows';

export const notify = defineAction({
  id: 'notify',
  label: 'Notify',
  description: 'Shows a message under “Needs you” until you open the run it came from',
  category,
  params: { title: text({ label: 'Title' }), text: optional(text({ label: 'Text', multiline: true })) },
  run({ params, services }) {
    services.flows.notify(params.title, params.text);
  },
});

export const sendEvent = defineAction({
  id: 'send-event',
  label: 'Send an event',
  description: 'Starts every flow that this event triggers, without waiting for them',
  category,
  params: {
    name: text({ label: 'Event', help: "One of the app's events, or a name of your own", placeholder: 'report.ready' }),
    payload: json<Record<string, unknown>>({ label: 'Event data', help: 'The flows read it as $.event: { "title": "…" }', default: {} }),
    flow: optional(text({ label: 'Only this flow', help: "The flow's ID. $.flow.id is the current flow" })),
  },
  run({ params, services }) {
    services.flows.emit(params.name, params.payload, { flow: params.flow });
  },
});
