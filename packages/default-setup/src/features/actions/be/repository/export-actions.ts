/**
 * Action Export Function
 *
 * Exports all actions as a portable JSON array,
 * stripping internal fields (id, entityType, timestamps, etc.).
 */

import { actionQueries } from './index.ts';
import { createExportDir } from '@apackdev/sdk/utils';
import { stripInternalFields, writeExportJson } from '@apackdev/sdk/utils';

export function exportActions(outputDir: string): { filePath: string; actionCount: number } {
  outputDir = createExportDir(outputDir, 'actions');
  const actions = actionQueries.all();

  const portable = stripInternalFields(actions);

  const filePath = writeExportJson(outputDir, 'exported-actions.json', portable);

  return { filePath, actionCount: portable.length };
}
