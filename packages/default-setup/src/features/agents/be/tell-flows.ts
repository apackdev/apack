// Says what happens in the chats to the flows the user made. No chat waits for one.
import { afterCommit } from '@apackdev/sdk/ears';
import { emitFlowEvent, tell } from '#generated/events.ts';

/** Tells the flows of something, once what is written now is kept */
export const tellFlows: typeof emitFlowEvent = (eventType, ...carries) => {
  emitFlowEvent(eventType, ...carries);
  // The flows of `features/brain` hear it by this one. Goes with that
  const [payload] = carries;
  afterCommit(() => tell('brain', { type: 'TRIGGER_BRAIN_EVENT', eventType, payload }));
};
