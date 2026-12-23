// Runs the flows, for as long as this system runs: it tells the engine which flows there are and what happens.
import type { SystemOf } from '@apackdev/sdk/define';
import { boundEars } from '@apackdev/sdk/ears';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { createLogger } from '@apackdev/sdk/logger';
import { emitFlowEvent, settingsOf, state } from '#features/scripts/doors.ts';
import { findScript, servicesFor } from '#features/scripts/find.ts';
import { findCatalog, findFlows } from '#features/flows/find.ts';
import { stepInWords } from '#features/flows/model/catalog.ts';
import { createFlowEngine, type FlowEngine } from '#features/flows/run/engine.ts';
import { historyLog } from '#features/flows/run/history.ts';
import { performStep } from '#features/flows/run/steps.ts';
import type { Contract } from './contract.ts';

const logger = createLogger('flows');

/** The engine of the system that is running */
let engine: FlowEngine | undefined;

export const flowsSystem: SystemOf<Contract> = state<
  { data: { isAppStarted: boolean } },
  | IncomingOnlyEventsOf<Contract>
  | Extract<HostLifecycleEvents, { type: 'CLIENT_CONNECTED' | 'PACK_CHANGED' | 'DATA_REPLACED' | 'FEATURE_SETTINGS_UPDATED' }>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  data: { isAppStarted: false },
  setup: () => {
    const started = createFlowEngine({
      tools: {
        log: historyLog,
        perform: (step, data, scope) => performStep(step, data, scope, { script: findScript, packStep: () => undefined, servicesFor }),
        words: (step) => stepInWords(findCatalog(), step),
      },
      warn: (message, details) => logger.warn(message, details),
    });
    engine = started;
    started.setPaused(settingsOf('flows').get().isPaused);
    started.setFlows(findFlows());
    const watching = boundEars().watch(findFlows, (flows) => started.setFlows(flows), { label: 'flows · what runs' });
    return () => {
      watching.stop();
      void started.close();
    };
  },
  on: {
    FLOW_EVENT: ({ name, payload, flow }) => engine?.emit({ name, payload }, flow),
    CLIENT_CONNECTED: (_event, { data }) => {
      // A window that opens later, or connects again, is no start of the app
      if (data.isAppStarted) return;
      emitFlowEvent('app.started', {});
      return { data: { isAppStarted: true } };
    },
    PACK_CHANGED: () => engine?.setFlows(findFlows()),
    // What a run holds of the old rows is gone
    DATA_REPLACED: () => engine?.stopAll(),
    FEATURE_SETTINGS_UPDATED: () => engine?.setPaused(settingsOf('flows').get().isPaused),
  },
  answers: {
    runNow: ({ flow, trigger, payload }, { refuse }) => {
      const started = flow.triggers.find(({ id }) => id === trigger);
      if (!started) throw refuse('not-found', 'What starts it was deleted');
      return engine!.runNow(flow, started, payload);
    },
    stop: ({ run }) => engine!.stop(run),
  },
});
