import type { NodeEntity } from '../../../extensions/steps/nodes.ts';
import type { ExecutionContext, StepInput } from '@apackdev/sdk/steps';
import { getStepBinding, stepRegistry } from '@apackdev/sdk/steps';
import { createLogger, reportError } from '@apackdev/sdk/logger';

const logger = createLogger('node-executor');

/** The machine a step runs as, which its handler tells how it ended */
interface StepActor {
  send(event: { type: 'COMPLETE'; result?: unknown } | { type: 'ERROR'; error?: unknown }): void;
}

/** Completes a step with nothing to run, after the spawn that runs it finishes */
function completeLater(actor: StepActor): void {
  queueMicrotask(() => {
    try {
      actor.send({ type: 'COMPLETE', result: { executed: true } });
    } catch {
      /* actor gone */
    }
  });
}

/** Records a step's error on its run node and fails it, after the spawn that runs it finishes */
function failLater(actor: StepActor, report: () => unknown): void {
  queueMicrotask(() => {
    const error = report();
    try {
      actor.send({ type: 'ERROR', error });
    } catch {
      /* actor gone */
    }
  });
}

export function executeStep(input: StepInput, node: NodeEntity, executionContext: ExecutionContext, actor: StepActor) {
  if (stepRegistry.isTrigger(node.nodeType)) {
    logger.warn(`Trigger node "${node.label}" executed as step — this shouldn't happen`);
    completeLater(actor);
    return;
  }

  const step = (phase: string) => ({
    phase,
    flowRunNodeId: executionContext.flowRunNodeId,
    runNodeId: input.runNodeId,
    nodeId: node.id,
    nodeLabel: node.label,
    nodeType: node.nodeType,
    eventType: executionContext.event?.type,
  });

  const accepted = getStepBinding(node.nodeType);
  const stepDef = accepted?.binding;
  if (!accepted || !stepDef?.runtime?.handler) {
    // A step with nothing to run fails rather than passing: the flow would otherwise carry on as if it had worked
    failLater(actor, () =>
      reportError({
        error: new Error(
          `No running pack provides step type "${node.nodeType}"; enable or install the pack that does, or wait for it to finish reloading`,
        ),
        source: `brain-${node.nodeType}`,
        step: step(`${node.nodeType}.handler`),
      }),
    );
    return;
  }

  const { handler, isAsync } = stepDef.runtime;
  const context: ExecutionContext = {
    ...executionContext,
    runtime: { ...executionContext.runtime, servicesForAction: accepted.servicesForAction },
  };

  if (isAsync) {
    const promise = handler(input, node, context, actor) as Promise<void>;
    promise.catch((err) => {
      const runtimeError = reportError({
        error: err,
        source: `brain-${node.nodeType}`,
        step: step(`${node.nodeType}.handler`),
      });
      try {
        actor.send({ type: 'ERROR', error: runtimeError });
      } catch {
        /* actor gone */
      }
    });
  } else {
    handler(input, node, context, actor);
  }
}
