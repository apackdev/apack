/**
 * Prompt Export Function
 *
 * Exports all prompts as a portable JSON array,
 * stripping internal fields (id, entityType, timestamps, etc.).
 */

import { promptQueries } from './index.ts';
import { createExportDir } from '@apackdev/sdk/utils';
import { stripInternalFields, writeExportJson } from '@apackdev/sdk/utils';

export function exportPrompts(outputDir: string): { filePath: string; promptCount: number } {
  outputDir = createExportDir(outputDir, 'prompts');
  const prompts = promptQueries.all();

  const portable = stripInternalFields(prompts);

  const filePath = writeExportJson(outputDir, 'exported-prompts.json', portable);

  return { filePath, promptCount: portable.length };
}
