/** Memo: Add — stores a memo, for the memo flow. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { AppServices } from '@apackdev/sdk/services';
import type { ServicesOf } from '@apackdev/sdk/define';
import type { memos } from '../../features/memos/feature.ts';

type Services = AppServices & ServicesOf<typeof memos>;

export const meta: ActionMeta = {
  label: 'Memo: Add',
  description: 'Stores a memo with the given text.',
  category: 'memos',
  input: {
    text: { type: 'string', description: 'Memo text', required: true },
  },
};

export async function action(params: Record<string, any>, services: Services) {
  const memo = services.memoStamp.write(String(params.text));
  return { success: true, memoId: memo.id };
}
