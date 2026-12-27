import { createEarsEngine } from '@elmdb/ears';
import { createTemporaryDatabases } from '@elmdb/ears/database';
import { _createEars, _factsOf } from '../ears/create-ears.ts';
import type { EarsClock, OpenEars } from '../ears/index.ts';
import { _engineSchema } from '../ears/row-rules.ts';
import { _RUN_HISTORY_RULES } from '../services/run-history.ts';

/** The process's test run histories, each removed when the process exits */
const databases = createTemporaryDatabases();

/** @internal A run history's database in a temporary directory of its own, held to the rules the app's is */
export function _openTestRunHistory({ clock }: { clock?: EarsClock } = {}): OpenEars {
  const { database } = databases.open({ schema: _engineSchema(_RUN_HISTORY_RULES) });
  const engine = createEarsEngine({ database, ...(clock && { clock }) });
  return { engine, ears: _createEars({ engine, rows: _factsOf(_RUN_HISTORY_RULES), ...(clock && { clock }) }) };
}
