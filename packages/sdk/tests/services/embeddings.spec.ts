// embedPending: the rows whose text is embedded as nothing yet, embedded through services.inference with the model that
// their entity names, and found by near; a change to a field that the embedding is made from leaves the row pending again.
import { describe, expect, it } from 'vitest';
import { boundHost } from '../../src/runtime/host-runtime.ts';
import { embedPending, embedSearchText } from '../../src/services/index.ts';
import { fakeInference, startTestRuntime } from '../../src/testing/index.ts';

/** Each text's meaning, as an axis of three */
const meaning = (text: string) => (text.includes('apple') ? [1, 0, 0] : text.includes('boat') ? [0, 1, 0] : [0, 0, 1]);
/** What a test does as each value is embedded, while the model call is in flight */
let whileEmbedding: (() => void) | undefined;
const inference = fakeInference('', {
  embedding: (text) => {
    whileEmbedding?.();
    return meaning(text);
  },
});

startTestRuntime({
  entityTypes: ['Card', 'Other'],
  rowRules: {
    Card: {
      fields: { text: { type: 'string' } },
      embed: { from: ['text'], chunk: 'paragraph', model: 'openai:text-embedding-3-small', dims: 3 },
    },
    Other: { fields: { text: { type: 'string' } }, embed: { from: ['text'], model: 'cohere:embed-english-v3.0', dims: 3 } },
  },
  serviceOverrides: new Map([['inference', inference]]),
});

describe('embedPending', () => {
  it("embeds what a write left pending with the entity's model, then near finds it, until its text changes", async () => {
    const ears = boundHost().ears;
    const card = ears.create('Card', { text: 'an apple\n\na boat' });
    const other = ears.create('Other', { text: 'stars' });
    expect(ears.query.of('Card').near([1, 0, 0]).ids()).toEqual([]);

    expect(await embedPending()).toEqual({ stored: 2, stale: 0 });
    expect(inference.calls.filter((call) => call.kind === 'embedding')).toEqual([
      { kind: 'embedding', model: 'openai:text-embedding-3-small', values: ['an apple', 'a boat'] },
      { kind: 'embedding', model: 'cohere:embed-english-v3.0', values: ['stars'] },
    ]);
    expect(ears.query.of('Card').near([0, 1, 0]).ids()).toEqual([card]);
    expect(ears.query.of('Other').near([0, 0, 1]).ids()).toEqual([other]);

    ears.update(card, { text: 'stars\n\na boat' });
    expect(ears.query.of('Card').near([0, 1, 0]).ids(), 'what it was embedded as goes with its text').toEqual([]);
    expect(ears.embeddings.pending('Card', 10)).toEqual([{ id: card, texts: ['stars', 'a boat'] }]);
    expect(await embedPending({ types: ['Card'] })).toEqual({ stored: 1, stale: 0 });
    expect(ears.query.of('Card').near([0, 0, 1], { k: 1 }).ids()).toEqual([card]);
    expect(await embedPending()).toEqual({ stored: 0, stale: 0 });
  });

  it("embeds a search's text with the model the entity names", async () => {
    expect(await embedSearchText('Other', 'a boat')).toEqual([0, 1, 0]);
    expect(inference.calls.at(-1)).toEqual({ kind: 'embedding', model: 'cohere:embed-english-v3.0', values: ['a boat'] });
  });

  it('embeds again a row whose text changed while its batch was being embedded', async () => {
    const ears = boundHost().ears;
    const card = ears.create('Card', { text: 'an apple' });
    whileEmbedding = () => {
      whileEmbedding = undefined;
      ears.update(card, { text: 'a boat' });
    };
    expect(await embedPending({ types: ['Card'] })).toEqual({ stored: 1, stale: 1 });
    // Its embedding is the boat's, made from its new text
    expect(ears.query.ids([card]).near([0, 1, 0]).hits()[0]!.score).toBeCloseTo(1, 5);
  });
});
