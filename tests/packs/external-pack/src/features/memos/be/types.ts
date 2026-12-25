import type { Memo } from '../entities.ts';

export interface MemoDTO {
  id: string;
  shortCode: Memo['shortCode'];
  text: string;
  createdAt: number;
}

export type IncomingMemosEvents = { type: 'ADD_MEMO'; text: string };

export type OutgoingMemosEvents = { type: 'MEMOS_CONNECTED'; memos: MemoDTO[] } | { type: 'MEMO_ADDED'; memo: MemoDTO };
