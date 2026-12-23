// The console shows a query's explain() as its plan's stages, and every other result as it did: told apart by the
// shape the engine answers, which this reads off a real explanation rather than writing one out
import { describe, expect, it } from 'vitest';
import { query } from '#generated/ears.ts';
import { threadCommands } from '../../../../../../../src/features/threads/be/repository/index.ts';
import { isExplanation } from '#features/database/fe/components/simple-table/composables/explanation.ts';

describe("the console's explanation display", () => {
  it('takes what explain() answers, and no other result a query returns', () => {
    threadCommands.create({ topic: 'Pinned', instructions: '' });
    const explained = query('Thread').where('pinned', false).explain();
    expect(isExplanation(explained)).toBe(true);
    expect(isExplanation(JSON.parse(JSON.stringify(explained))), 'as it arrives over the bus').toBe(true);
    for (const other of [
      query('Thread').ids(),
      query('Thread').pickAll(),
      query('Thread').pickOne(),
      query('Thread').count(),
      { ids: [], visited: 0, ms: 0 },
      null,
    ])
      expect(isExplanation(other), JSON.stringify(other)).toBe(false);
  });
});
