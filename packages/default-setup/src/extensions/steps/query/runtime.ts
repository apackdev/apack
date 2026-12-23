import type { ExecutionContext, StepInput } from '@apackdev/sdk/steps';
import { reportError, createLogger } from '@apackdev/sdk/logger';
import { isModelId } from '@apackdev/sdk/models';
import { databaseService } from '../../../features/database/be/services/database.ts';
import { promptService } from '../../../features/prompts/be/services/prompt.ts';
import { services } from '@apackdev/sdk/services';
import { executeQuery } from '#features/database/be/execute/query.ts';
import { WRITE_HELPER_NAMES } from '@apackdev/sdk/database-console';
import { DEFAULT_MODEL } from '../llm/model.ts';
import { DEFAULT_RESULT_KEY } from './result-key.ts';
import type { QueryNode } from './types.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const brainLogger = createLogger('brain', { debug: true });

/** The prompt (content/prompts/db-query-system.ts) that describes the database and the query API to the model */
const QUERY_SYSTEM_PROMPT = 'DB Query System';

/**
 * The database console's write helpers. The query executor doesn't provide them, so a query calling one fails
 * with "<name> is not defined" before it writes anything.
 */
const WRITE_HELPERS = new Set(WRITE_HELPER_NAMES);

/** The model's reply without a markdown code fence around it */
function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:typescript|ts|javascript|js)?\n?/, '')
    .replace(/\n?```$/, '')
    .trim();
}

export async function handler(input: StepInput, node: unknown, ctx: ExecutionContext, actor: unknown) {
  const n = node as QueryNode;
  const a = actor as { send: (event: { type: string; result?: unknown; error?: unknown }) => void };

  try {
    if (typeof n.prompt !== 'string' || !n.prompt.trim()) {
      throw new Error(`Query step "${n.label}" has no prompt`);
    }
    const model = n.model || DEFAULT_MODEL;
    if (!isModelId(model)) {
      throw new Error(`Query step "${n.label}" names model "${model}": expected provider:model, e.g. ${DEFAULT_MODEL}`);
    }

    const { schema, topology } = databaseService.buildQueryContext();
    const instructions = promptService.usePrompt(QUERY_SYSTEM_PROMPT, { schema, topology });
    if (!instructions) {
      throw new Error(`Query step "${n.label}" needs the "${QUERY_SYSTEM_PROMPT}" prompt, which isn't in the database`);
    }

    brainLogger.debug(`Generating query for node: ${n.label}`, { model, prompt: n.prompt });

    let reply: string;
    try {
      reply = (await services.inference.generateText({ model, instructions, prompt: n.prompt })).text;
    } catch (error) {
      throw new Error(`Query step "${n.label}" couldn't generate its query with ${model}: ${errorMessage(error)}`);
    }

    const query = stripCodeFence(reply);
    if (!query) {
      throw new Error(`Query step "${n.label}": ${model} returned no query`);
    }

    let rows: unknown;
    try {
      rows = await executeQuery(query);
    } catch (error) {
      const message = errorMessage(error);
      const missing = /^(\w+) is not defined$/.exec(message)?.[1];
      if (missing && WRITE_HELPERS.has(missing)) {
        throw new Error(`Query step "${n.label}" generated a query that writes (${missing}); query steps only read. Query:\n${query}`);
      }
      throw new Error(`Query step "${n.label}" generated a query that failed: ${message}. Query:\n${query}`);
    }

    brainLogger.debug(`Query completed for node: ${n.label}`, { query });

    a.send({ type: 'COMPLETE', result: { query, [n.resultKey || DEFAULT_RESULT_KEY]: rows } });
  } catch (error) {
    const runtimeError = reportError({
      error,
      source: 'brain-query',
      step: {
        phase: 'query.execute',
        flowRunNodeId: ctx.flowRunNodeId,
        runNodeId: input.runNodeId,
        nodeId: n.id,
        nodeLabel: n.label,
        nodeType: n.nodeType,
        eventType: ctx.event?.type,
      },
    });
    a.send({ type: 'ERROR', error: runtimeError });
  }
}
