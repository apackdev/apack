// What the app tells the flows of, as a spec hears it.
import { onTestFinished } from 'vitest';
import { testRootEvents } from '@apackdev/sdk/testing';

/** What the flows are told from now until the test ends: the name of each event, with what it carries */
export function hearFlowEvents(): [name: unknown, payload: unknown][] {
  const heard: [unknown, unknown][] = [];
  onTestFinished(
    testRootEvents.onSystemSend(({ event }) => {
      if (event.type === 'FLOW_EVENT') heard.push([event.name, event.payload]);
    }),
  );
  return heard;
}
