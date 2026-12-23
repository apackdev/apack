import type { ExecutionContext, StepInput, FieldMapping } from '@apackdev/sdk/steps';
import type { IdOf } from '@apackdev/sdk/define';
import type { NodeEntity } from '../nodes.ts';
import { flowsQueries } from '../../../features/flows/be/repository/index.ts';
import { actionQueries } from '../../../features/actions/be/repository/index.ts';
import { createLogger, reportError } from '@apackdev/sdk/logger';
import { runActionCode } from './sandbox.ts';

const brainLogger = createLogger('brain', { debug: true });

interface ActionNodeConfig {
  mode?: 'template' | 'code';
  actionFn?: string;
  params?: Record<string, unknown>;
  fieldMappings?: FieldMapping[];
}

type ActionNode = NodeEntity & ActionNodeConfig;

export async function handler(input: StepInput, node: unknown, ctx: ExecutionContext, actor: unknown) {
  const n = node as ActionNode;
  const a = actor as { send: (event: unknown) => void };
  const nodeData = input.settings;

  let actionId: string | undefined;
  let actionLabel: string | undefined;

  try {
    brainLogger.debug(`Executing action node: ${n.label}`, {
      runNodeId: input.runNodeId,
      node: n,
      nodeAttributeKeys: Object.keys(nodeData),
    });

    if (n.mode === 'code' && n.actionFn) {
      const params: Record<string, unknown> = {
        event: ctx.event,
        steps: ctx.steps,
        lastStep: ctx.lastStep,
      };

      brainLogger.debug(`Executing inline action code for: ${n.label}`, params);

      const result = await runActionCode(n.actionFn, {
        label: n.label,
        params,
        servicesForAction: ctx.runtime.servicesForAction,
        flowId: ctx.flowRunNodeId,
      });

      brainLogger.debug(`Inline action completed successfully:`, { nodeLabel: n.label, result });
      a.send({ type: 'COMPLETE', result });
      return;
    }

    actionId = flowsQueries.getNodeActionId(n.id);

    if (!actionId) {
      throw new Error('No action linked to this node');
    }

    const action = actionQueries.byId(actionId as IdOf);
    if (!action) {
      throw new Error(`Action not found: ${actionId}`);
    }
    actionLabel = action.label;

    brainLogger.debug(`Found action: ${action.label}`, {
      input: Object.keys(action.input || {}),
    });

    const params: Record<string, unknown> = input.params;

    brainLogger.debug(`Executing action with resolved params:`, params);

    const result = await runActionCode(action.actionFn, {
      label: action.label,
      params,
      servicesForAction: ctx.runtime.servicesForAction,
      flowId: ctx.flowRunNodeId,
    });

    brainLogger.debug(`Action completed successfully:`, {
      nodeLabel: n.label,
      actionLabel: action.label,
      result,
    });

    a.send({ type: 'COMPLETE', result });
  } catch (error) {
    const runtimeError = reportError({
      error,
      source: 'brain-action',
      step: {
        phase: 'action.execute',
        flowRunNodeId: ctx.flowRunNodeId,
        runNodeId: input.runNodeId,
        nodeId: n.id,
        nodeLabel: n.label,
        nodeType: n.nodeType,
        actionId: actionId as IdOf | undefined,
        actionLabel,
        eventType: ctx.event?.type,
      },
    });

    a.send({ type: 'ERROR', error: runtimeError });
  }
}
