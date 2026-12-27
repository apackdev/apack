// Runs the flows, for as long as this system runs: it tells the engine which flows there are and what happens.
import type { CommandScope, FlowDefinition, SystemOf } from '@apackdev/sdk/define';
import { boundEars } from '@apackdev/sdk/ears';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { createLogger } from '@apackdev/sdk/events';
import { answered } from '@apackdev/state';
import { afterCommit } from '#generated/ears.ts';
import { emitFlowEvent } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { state } from '#generated/state.ts';
import { findScript, servicesFor } from '#features/scripts/find.ts';
import { findCatalog, findFlows, findPackStep } from '#features/flows/find.ts';
import { stepInWords } from '#features/flows/model/catalog.ts';
import { withNotice, withoutSeen, type Notice } from '#features/flows/model/notices.ts';
import { createFlowEngine, type FailedRun, type FlowEngine } from '#features/flows/run/engine.ts';
import { historyLog } from '#features/flows/run/history.ts';
import { performStep } from '#features/flows/run/steps.ts';
import type { Contract } from './contract.ts';

const logger = createLogger('flows');

/** The engine of the system that is running */
let engine: FlowEngine | undefined;

/**
 * Runs one trigger of a flow as it is on the screen, saved or not, as if this had just happened. Answers the id of the run,
 * which is in the history by then. It is `async` so that it runs in no unit: the history takes no write inside of one
 */
export async function runNow(
  { flow, trigger, payload }: { flow: FlowDefinition; trigger: string; payload: unknown },
  { refuse }: CommandScope<'not-found'>,
): Promise<string> {
  const started = flow.triggers.find(({ id }) => id === trigger);
  if (!started) throw refuse('not-found', 'The trigger was deleted');
  if (!engine) throw new Error("Flows aren't running");
  return engine.runNow(flow, started, payload);
}

interface FlowsShape {
  data: {
    isAppStarted: boolean;
    /** What the person has not looked at yet, the oldest first */
    notices: readonly Notice[];
  };
  internal: { type: 'RUN_FAILED' } & FailedRun;
}

export const flowsSystem: SystemOf<Contract, FlowsShape> = state<
  FlowsShape,
  | IncomingOnlyEventsOf<Contract>
  | Extract<HostLifecycleEvents, { type: 'CLIENT_CONNECTED' | 'PACK_CHANGED' | 'DATA_REPLACED' | 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  data: { isAppStarted: false, notices: [] },
  setup: ({ raise }) => {
    const started = createFlowEngine({
      tools: {
        log: historyLog,
        perform: (step, data, scope) => performStep(step, data, scope, { script: findScript, packStep: findPackStep, servicesFor }),
        words: (step) => stepInWords(findCatalog(), step),
      },
      warn: (message, details) => logger.warn(message, details),
      failed: (run) => raise({ type: 'RUN_FAILED', ...run }),
    });
    engine = started;
    started.setPaused(settingsOf('flows').get().isPaused);
    started.setFlows(findFlows());
    const watching = boundEars().watch(findFlows, (flows) => started.setFlows(flows), { label: 'flows · what runs' });
    return () => {
      watching.stop();
      return started.close();
    };
  },
  on: {
    // A run is in the history from its start, and the history takes nothing while this step's unit is open
    FLOW_EVENT: ({ name, payload, flow }) => {
      afterCommit(() => engine?.emit({ name, payload }, flow));
    },
    NOTICE: ({ title, text, run }, { data }) => ({ data: { notices: withNotice(data.notices, { title, text, run }) } }),
    CLIENT_CONNECTED: (_event, { data }) => {
      // A window that opens later, or connects again, is no start of the app
      if (data.isAppStarted) return;
      emitFlowEvent('app.started', {});
      return { data: { isAppStarted: true } };
    },
    PACK_CHANGED: () => {
      engine?.setFlows(findFlows());
    },
    // What a run holds of the old rows is gone
    DATA_REPLACED: () => {
      engine?.stopAll();
    },
    FEATURE_SETTINGS_UPDATED: () => {
      engine?.setPaused(settingsOf('flows').get().isPaused);
    },
  },
  internal: {
    RUN_FAILED: ({ flow, trigger, error, run }, { data }) => ({
      data: { notices: withNotice(data.notices, { title: flow.label, text: error, run, failed: { flow: flow.id, trigger } }) },
    }),
  },
  answers: {
    stop: ({ run }) => engine!.stop(run),
    seen: ({ run }, { data }) => answered(null, { data: { notices: withoutSeen(data.notices, run) } }),
  },
});
