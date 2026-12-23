// The E2E suite's door to the backend's systems, `window.__e2eSystems`: what `@apackdev/testing`'s `app.send` and
// `app.ask` call, and nothing else does.
import { BUS_LINK_TARGET, BUS_SEND_ASK, encodeBusSendPayload } from '@apackdev/host/transport/link-protocol';
import { _askOver, type Message, type UntypedAskOutcome } from '@apackdev/sdk/events';
import { windowTransport } from '@/transport';

type SystemEvent = Message['event'];

export interface E2eSystems {
  /** Sends a backend system an event, resolving once the API accepted it and rejecting with its refusal */
  send(to: string, event: SystemEvent): Promise<void>;
  /** Asks a backend feature, resolving with how it ended */
  ask(to: string, event: SystemEvent): Promise<UntypedAskOutcome>;
}

export const e2eSystems: E2eSystems = {
  send: async (to, event) => {
    const outcome = await _askOver(windowTransport, BUS_LINK_TARGET, BUS_SEND_ASK, encodeBusSendPayload({ to, event }));
    if (!outcome.ok) throw new Error(outcome.failure.message);
  },
  ask: (to, { type, ...args }) => _askOver(windowTransport, to, type, args),
};
