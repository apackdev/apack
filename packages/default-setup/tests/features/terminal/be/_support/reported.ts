// What the person is told of a failure that no ask is answered with.
import { expect } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import { takeSystemErrors } from '@apackdev/tools/testing/harness';

/** The one failure that is reported, once it is */
export async function reported() {
  const all: ReturnType<typeof takeSystemErrors> = [];
  await settles(() => {
    all.push(...takeSystemErrors());
    expect(all, 'what was reported').toHaveLength(1);
  });
  return all[0]!;
}
