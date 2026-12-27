// The app's data for a spec that needs a second database beside it: one kind of row, in a database on disk
import type { DataRules } from '@apackdev/sdk/ears';
import { _factsOf } from '@apackdev/sdk/runtime/internals';
import { openDatabaseStore, type OpenStore } from '../../src/database/open.ts';

const rules: DataRules = { entities: { Note: { fields: { title: { type: 'string' } } } }, relations: {} };

export const openNotes = (dir: string): OpenStore =>
  openDatabaseStore({ path: dir, schema: { dataRules: () => rules, rowFacts: _factsOf(rules) } });
