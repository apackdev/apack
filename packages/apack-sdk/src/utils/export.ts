/**
 * Shared Export Utilities
 *
 * Common functions used across multiple system export files.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

const INTERNAL_FIELDS = ['id', 'entityType', 'createdAt', 'updatedAt', 'trashedAt'] as const;

export function stripInternalFields<T extends object>(items: T[]): Record<string, unknown>[] {
  return items.map((item) => {
    const copy = { ...item } as Record<string, unknown>;
    for (const field of INTERNAL_FIELDS) {
      delete copy[field];
    }
    return copy;
  });
}

export function writeExportJson(outputDir: string, filename: string, data: unknown): string {
  const filePath = path.join(outputDir, filename);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  return filePath;
}
