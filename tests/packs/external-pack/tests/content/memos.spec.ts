import { describe, expect, it } from 'vitest';
import { importContent } from '@apackdev/testing/harness';
import { getCommands } from '@apackdev/sdk/commands';
import { untypedQuery } from '@apackdev/sdk/ears';
import { memoQueries } from '../../src/features/memos/be/repository.ts';

describe('memo content', () => {
  it('content memos from its markdown format and its compiler module format', async () => {
    const counts = await importContent();
    // This pack's memos, exactly. The run also writes its command documents, which the slash-command case below pins,
    // so this matches rather than equals.
    expect(counts).toMatchObject({
      memos: { created: 1, updated: 0, skipped: 0 },
      'quick-memos': { created: 1, updated: 0, skipped: 0 },
    });
    expect(
      memoQueries
        .all()
        .map((memo) => memo.text)
        .sort(),
    ).toEqual(['Written by a compiler module', 'Written from markdown\n']);
  });

  it('starts each test from an empty database and skips unchanged rows on a re-apply', async () => {
    expect(memoQueries.all()).toEqual([]);
    await importContent({ keys: ['memos'] });
    expect(await importContent({ keys: ['memos'] })).toEqual({ memos: { created: 0, updated: 0, skipped: 1 } });
  });
});

// A pack's slash commands are the fields of documents in the folder its content names under the SDK's `commands` key
describe('slash commands', () => {
  it.each([
    { document: 'Memo commands', name: 'memo-list', placeholder: 'Tag (optional)' },
    { document: 'e2e-fixture commands', name: 'memo-quick', placeholder: 'What to note' },
  ])('writes the document "$document" and has its command served', async ({ document, name, placeholder }) => {
    await importContent({ keys: ['commands'] });

    const [written] = untypedQuery('Document').where('name', document).pickAll();
    expect(written.documentType).toBe('commands');
    expect(written.content).toEqual([{ type: 'field', fields: [{ key: name, value: placeholder }] }]);
    expect(getCommands()).toContainEqual({ name, placeholder });
  });
});
