import { state } from '#generated/state.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';

// import { addMessageToLatestThread, getLatestMessage } from './accessors';
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import { EARS } from '@apackdev/sdk/ears';
import { flowsCommands, flowsQueries } from './repository/index.ts';
import { actionQueries } from '#features/actions/be/repository/index.ts';
import { promptQueries } from '#features/prompts/be/repository/index.ts';
import type { Contract } from './contract.ts';
import { createLogger } from '@apackdev/sdk/logger';
import { availableModels } from '@apackdev/sdk/models';
import type { ActionEntity, PromptEntity } from '@apackdev/sdk';
import { compileFlowDSL, validateFlowDSL, exportFlowsToDSL, type FlowDSL, type ValidationError } from '@apackdev/sdk/build';

const logger = createLogger('flows');

/**
 * Format validation errors into a cleaner, deduplicated format.
 * Groups missing actions/prompts and shows "Available" list only once.
 */
function formatValidationErrors(errors: ValidationError[], available: { actions: string[]; prompts: string[] }): string[] {
  const missingActions = new Set<string>();
  const missingPrompts = new Set<string>();
  const otherErrors: string[] = [];

  for (const error of errors) {
    // Extract missing action/prompt names from error messages
    const actionMatch = error.message.match(/Action "([^"]+)" not found/);
    const promptMatch = error.message.match(/Prompt "([^"]+)" not found/);

    if (actionMatch) {
      missingActions.add(actionMatch[1]);
    } else if (promptMatch) {
      missingPrompts.add(promptMatch[1]);
    } else {
      // Non-reference errors: show path and message
      otherErrors.push(`${error.path}: ${error.message}`);
    }
  }

  const result: string[] = [];

  if (missingActions.size > 0) {
    result.push(`${missingActions.size} action(s) not found: ${Array.from(missingActions).join(', ')}`);
    result.push(`Available actions: ${available.actions.join(', ') || '(none)'}`);
  }

  if (missingPrompts.size > 0) {
    result.push(`${missingPrompts.size} prompt(s) not found: ${Array.from(missingPrompts).join(', ')}`);
    result.push(`Available prompts: ${available.prompts.join(', ') || '(none)'}`);
  }

  result.push(...otherErrors);

  return result;
}

/**
 * The flows system writes flows: their nodes and edges, their labels, which one is the root. What a window shows of
 * them is the feature's views (`views.ts`) — the list, and the open flow's graph — which run again after each write,
 * so it sends a window only answers: to its writes, and the model catalog it asks for as it starts.
 */
/**
 * A window's asks of the flows system, each answered to whoever asked: with what a create, an import or an export made,
 * or that a write landed, or why it was refused. The editor applies its own edits at once and holds the flow's view while any of its writes is
 * unanswered, which the table holds whichever way a handler ends — an unanswered one would hold the view for good.
 * What the write changed reaches every window through the \`graph\` view.
 */
export const flowsSystem: SystemOf<Contract> = state<{}, IncomingOnlyEventsOf<Contract>, NormalizeAsks<ContractAsks<Contract>>>()({
  answers: {
    GET_MODEL_CATALOG: () => ({ models: availableModels }),
    CREATE_FLOW: () => {
      const { flow } = flowsCommands.createFlowWithEntryNode();
      logger.info('Created a flow', { flowId: flow.id });
      // Only the window that asked opens it; every window's list has it through the list view
      return { flowId: flow.id };
    },
    UPDATE_FLOW_LABEL: (args) => {
      flowsCommands.updateFlowLabel(args.flowId as IdOf, args.label);
    },
    DELETE_FLOW: (args) => {
      flowsCommands.deleteFlow(args.flowId as IdOf);
      logger.info('Deleted a flow', { flowId: args.flowId });
    },
    CREATE_NODE: (args) => {
      const node = flowsCommands.createNode(args.flowId as IdOf, args.nodeData);
      return { tempId: args.tempId, nodeId: node.id, node };
    },
    UPDATE_NODE: (args) => {
      flowsCommands.updateNode(args.nodeId as IdOf, args.nodeData);
    },
    DELETE_NODE: (args) => {
      flowsCommands.deleteNode(args.nodeId as IdOf);
    },
    CREATE_EDGE: (args) => {
      const { sourceId, targetId, sourceHandle, targetHandle } = args;
      const { relId } = flowsCommands.createEdge(sourceId as IdOf, targetId as IdOf, {
        sourceHandle,
        targetHandle,
      });
      return { sourceId: sourceId as IdOf, targetId: targetId as IdOf, relId, sourceHandle, targetHandle };
    },
    DELETE_EDGE: (args) => {
      flowsCommands.deleteEdge(args.edgeId as EARS.RelationId);
    },
    UPDATE_EDGE: (args) => {
      flowsCommands.updateEdge(args.edgeId as EARS.RelationId, {
        source: args.source as IdOf,
        target: args.target as IdOf,
        sourceHandle: args.sourceHandle,
        targetHandle: args.targetHandle,
      });
    },
    REINDEX_HANDLES: (args) => {
      flowsCommands.reindexHandles(args.nodeId as IdOf, args.prefix, args.index, args.direction);
    },
    SET_ROOT_FLOW: (args) => {
      const previous = flowsQueries.rootFlow();
      if ((args.flowId ?? undefined) === previous) return;
      logger.info('Changing the root flow', { previousRootFlowId: previous, rootFlowId: args.flowId });
      if (args.flowId) flowsCommands.grantRootFlowRole(args.flowId as IdOf);
      else if (previous) flowsCommands.revokeRootFlowRole(previous);
    },
    // Refused, naming every reference it could not resolve, unless every one resolves against the actions and prompts
    IMPORT_DSL: ({ dsl }, { refuse }) => {
      logger.info('Importing DSL flows', { flowCount: Object.keys(dsl || {}).length });

      const actions = actionQueries.all();
      const prompts = promptQueries.all();
      const available = {
        actions: actions.map((a: ActionEntity) => a.label),
        prompts: prompts.map((p: PromptEntity) => p.label),
      };

      const validation = validateFlowDSL(dsl, available);
      if (!validation.valid) {
        const errors = formatValidationErrors(validation.errors, available);
        logger.warn('DSL validation failed', { errors });
        throw refuse('invalid', errors.join('\n'));
      }

      const compiled = compileFlowDSL(dsl as FlowDSL, {
        actions: new Map<string, string>(actions.map((a: ActionEntity) => [a.label, a.id])),
        prompts: new Map<string, string>(prompts.map((p: PromptEntity) => [p.label, p.id])),
      });
      const { flowIds } = flowsCommands.importFromDSL(compiled);

      logger.info('DSL import complete', { flowIds });
      return { flowIds };
    },
    EXPORT_DSL: ({ directory, flowId }) => {
      logger.info('Exporting flows to DSL', { directory, flowId });
      const { filePath, flowCount, skipped } = exportFlowsToDSL(directory, {
        rootFlowRole: 'root_flow',
        flowIds: flowId ? [flowId] : undefined,
      });
      logger.info('DSL export complete', { filePath, flowCount });
      return { filePath, flowCount, skipped };
    },
  },
});

export default flowsSystem;
