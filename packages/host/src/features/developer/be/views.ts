// What windows follow of the database and of the app's logs.
import path from 'node:path';
import type { ViewDefinitions } from '@apackdev/sdk/framework';
import { feedView } from '../../../views/index.ts';
import type { DeveloperViews } from '../asks.ts';
import { LOG_FILES, type LogRequest } from '../logs.ts';
import { readCatalog, readRow, readRows } from './data.ts';
import { followLog } from './log-files.ts';
import { findSavedQueries } from './saved-queries.ts';

const reads = {
  catalog: readCatalog,
  rows: readRows,
  row: readRow,
  savedQueries: findSavedQueries,
} satisfies Omit<DeveloperViews, 'log'>;

export const developerViews: ViewDefinitions & Record<keyof DeveloperViews, unknown> = {
  ...reads,
  log: feedView<LogRequest>(({ log, ...request }, shown) => {
    const directory = process.env.APACK_LOG_DIR;
    if (directory) return followLog(path.join(directory, LOG_FILES[log]), request, shown);
    queueMicrotask(() => shown.fail("apack was started without a folder for its logs (APACK_LOG_DIR), so it doesn't keep any."));
    return () => {};
  }),
};
