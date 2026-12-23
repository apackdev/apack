// The prompts surface's form sends a prompt's output schema with its other fields: the prompts system stores it
// when the prompt is created, updated or imported
import { describe, expect, it } from 'vitest';
import { startApp } from '@apackdev/testing/harness';
import { promptQueries, promptCommands } from '../../../../src/features/prompts/be/repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';

const schema = { type: 'object', properties: { summary: { type: 'string' } } };
const byLabel = (label: string) => promptQueries.byLabel(label);

const promptsApp = async () => {
  const app = await startApp({ systems: ['prompts'] });
  await app.connect();
  return app;
};

describe("a prompt's output schema", () => {
  it('is stored when the prompt is created and updated', async () => {
    const app = await promptsApp();
    await app.send('prompts', { type: 'CREATE_PROMPT', label: 'Summarize', inputs: {}, templateFn: 'return "hi"', outputSchema: schema });
    const created = byLabel('Summarize')!;
    expect(created.outputSchema).toEqual(schema);

    const changed = { type: 'object', properties: { title: { type: 'string' } } };
    await app.send('prompts', { type: 'UPDATE_PROMPT', promptId: created.id, outputSchema: changed });
    expect(promptQueries.byId(created.id as IdOf)!.outputSchema).toEqual(changed);
  });

  it('is gone once an update takes it away, and stays with one that does not name it', async () => {
    const app = await promptsApp();
    const { id } = promptCommands.create({ label: 'Summarize', templateFn: 'return "hi"', outputSchema: schema });

    await app.send('prompts', { type: 'UPDATE_PROMPT', promptId: id, label: 'Renamed' });
    expect(promptQueries.byId(id)).toMatchObject({ label: 'Renamed', outputSchema: schema });

    await app.send('prompts', { type: 'UPDATE_PROMPT', promptId: id, outputSchema: null });
    expect(promptQueries.byId(id)).not.toHaveProperty('outputSchema');
  });

  it('is stored when prompts are imported', async () => {
    const app = await promptsApp();
    expect(
      await app.ask(
        'prompts',
        { type: 'IMPORT_PROMPTS', prompts: [{ label: 'Imported', templateFn: 'return "hi"', outputSchema: schema }] },
        { client: 'c-main' },
      ),
    ).toEqual({ ok: true, value: { count: 1 } });
    expect(byLabel('Imported')!.outputSchema).toEqual(schema);
  });
});
