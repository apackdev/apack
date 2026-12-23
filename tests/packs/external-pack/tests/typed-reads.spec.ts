// What a component reads of a feature through `#generated/fe`, typed from what the feature answers.
import { describe, expect, it } from 'vitest';
import { useFeature } from '#generated/fe.ts';

describe("typed reads of a feature's views", () => {
  it('types what a view answers, and refuses a view or a feature the pack has not', () => {
    // Never called: tsc checks these lines when it runs over the pack's tests
    const reads = () => {
      const memos = useFeature('memos').view.all();
      const text: string | undefined = memos.data?.[0]?.text;
      // @ts-expect-error a memo has no such field
      void memos.data?.[0]?.nonsense;
      // @ts-expect-error the feature has no such view
      useFeature('memos').view.none();
      // @ts-expect-error no feature of this pack has that name
      useFeature('library');
      return text;
    };
    expect(reads).toBeTypeOf('function');
  });
});
