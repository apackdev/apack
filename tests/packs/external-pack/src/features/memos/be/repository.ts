import { create, get, query } from '#generated/ears.ts';
import type { Memo } from '../entities.ts';
import type { MemoDTO } from './types.ts';

/** A memo as a read gives it back: its shape's fields and the short code the engine numbered it with */
function toDTO(memo: Memo): MemoDTO {
  return { id: memo.id, shortCode: memo.shortCode, text: memo.text, createdAt: memo.createdAt };
}

// What the rest of the pack reads and writes of the memos
export const memoQueries = {
  all: (): MemoDTO[] => query.of('Memo').all().map(toDTO),
};

export const memoCommands = {
  add: (text: string): MemoDTO => toDTO(get(create('Memo', { text }))!),
};
