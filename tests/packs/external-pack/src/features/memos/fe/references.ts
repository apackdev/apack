import { useSurfaceState } from '#generated/fe.ts';
import type { ReferenceItem } from '@apackdev/sdk/fe/references';

export const useItems = () =>
  useSurfaceState('memos', (state): ReferenceItem[] =>
    state.memos.map((memo) => ({
      id: memo.id,
      label: memo.text,
      shortCode: memo.shortCode,
      type: 'memo',
    })),
  );
