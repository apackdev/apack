import type { IdOf } from '../../../../../../../src/define/index.ts';
import type { Note } from '../entities.ts';

export type Contract = {
  incoming: { type: 'NOTE.OPEN'; id: IdOf<'Note'> } | { type: 'NOTE.CLOSE' };
  asks: {
    rename: { args: { id: IdOf<'Note'>; title: string }; answer: Note; refuses: { 'not-found': { id: string } } };
    count: { answer: number };
    export: { args: { path: string }; progress: { done: number } };
  };
  outgoing: { type: 'NOTE.RENAMED'; id: IdOf<'Note'> };
};
