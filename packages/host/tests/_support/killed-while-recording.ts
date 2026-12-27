// A process that records a run as the app does, over both of its databases in the folder it is given, and is killed as it
// writes the next one down. It ends itself, so none is left when whoever started it has gone.
import * as path from 'node:path';
import { _bindEars, afterCommit, transact, untypedCreate } from '@apackdev/sdk/ears';
import { openRunHistory } from '../../src/database/open.ts';
import { createRunHistory } from '../../src/services/run-history.ts';
import { openNotes } from './notes-database.ts';

const dir = process.argv[2]!;
_bindEars(openNotes(path.join(dir, 'data')).ears);
const history = createRunHistory(openRunHistory(path.join(dir, 'runs')).ears);

transact(() => {
  untypedCreate('Note', { title: 'kept' });
  afterCommit(() => {
    const run = history.start({ kind: 'flow', label: 'Goes on', flowId: 'Flow-a' });
    const said = history.start({ kind: 'step', label: 'Say', type: 'action', stepId: 'say', parentId: run.id });
    history.finish(said.id, 'completed', { result: 'Said' });
    history.start({ kind: 'step', label: 'Wait', type: 'action', stepId: 'wait', parentId: run.id });
  });
});
transact(() => {
  untypedCreate('Note', { title: 'cut short' });
  afterCommit(() => history.start({ kind: 'flow', label: 'Never began', flowId: 'Flow-b' }));
  process.kill(process.pid, 'SIGKILL');
});
