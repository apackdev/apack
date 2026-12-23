// The query step asks the model for a read-only EARS query from its prompt and the "DB Query System" prompt,
// runs it with the database console's query executor and completes with { query, [as]: rows }
import { beforeEach, describe, expect, it } from 'vitest';
import { mockInference, mockService, importContent } from '@apackdev/testing/harness';
import type { ExecutionContext, StepInput } from '@apackdev/sdk/steps';
import { actionCommands, actionQueries } from '../../../../src/features/actions/be/repository/index.ts';
import { handler } from '#extensions/steps/query/runtime.ts';
import { DEFAULT_MODEL } from '#extensions/steps/llm/model.ts';

type Sent = { type: string; result?: unknown; error?: { message?: string } };

function run(node: Record<string, unknown>) {
  const sent: Sent[] = [];
  const actor = { send: (event: Sent) => sent.push(event) };
  const input: StepInput = { runNodeId: 'RunNode-query', settings: {}, params: {} };
  return handler(
    input,
    { label: 'Find actions', nodeType: 'query', prompt: 'Labels of every action', ...node },
    {} as ExecutionContext,
    actor,
  ).then(() => sent);
}

const errorMessage = (sent: Sent[]) => {
  expect(sent.map((event) => event.type)).toEqual(['ERROR']);
  return sent[0].error?.message ?? '';
};

describe('query step', () => {
  beforeEach(async () => {
    await importContent({ keys: ['prompts'] });
    actionCommands.create({ label: 'Alpha', actionFn: 'return 1' });
    actionCommands.create({ label: 'Beta', actionFn: 'return 2' });
  });

  it("runs the model's query and completes with the query and its rows under `as`", async () => {
    const query = "return query(EARS.Entity.Action).pick(['label']).map((a) => a.label).sort();";
    const inference = mockInference('```ts\n' + query + '\n```');

    const sent = await run({ resultKey: 'labels', model: 'openai:gpt-4o-mini' });

    expect(sent).toEqual([{ type: 'COMPLETE', result: { query, labels: ['Alpha', 'Beta'] } }]);
    expect(inference.calls[0]).toMatchObject({ model: 'openai:gpt-4o-mini', messages: [{ role: 'user', text: 'Labels of every action' }] });
    // The system prompt describes the live database
    expect(inference.calls[0].kind === 'text' && inference.calls[0].instructions).toContain('Action (2)');
  });

  it('stores the rows under `rows` with the default model when the node names neither', async () => {
    const inference = mockInference('return query(EARS.Entity.Action).count();');

    const sent = await run({});

    expect(sent).toEqual([{ type: 'COMPLETE', result: { query: 'return query(EARS.Entity.Action).count();', rows: 2 } }]);
    expect(inference.calls[0].model).toBe(DEFAULT_MODEL);
  });

  it('fails, writing nothing, when the model returns a query that writes', async () => {
    const actionId = actionQueries.all().find((a: { label: string }) => a.label === 'Alpha')!.id;
    mockInference(`write('${actionId}').set('label', 'Changed'); return true;`);

    const message = errorMessage(await run({}));

    expect(message).toContain('Query step "Find actions" generated a query that writes (write); query steps only read');
    expect(
      actionQueries
        .all()
        .map((a: { label: string }) => a.label)
        .sort(),
    ).toEqual(['Alpha', 'Beta']);
  });

  it('fails with the error of a query that does not run', async () => {
    mockInference('return query(EARS.Entity.Action).pick([');

    expect(errorMessage(await run({}))).toContain('Query step "Find actions" generated a query that failed:');
  });

  it("reports the provider's error when the model can't be called, as without an API key", async () => {
    mockService('inference', {
      generateText: async () => {
        throw new Error('No API key for anthropic: add one in Settings → Providers');
      },
    });

    expect(errorMessage(await run({}))).toMatch(/Query step "Find actions"[\s\S]*No API key for anthropic/);
  });
});
