import * as fs from 'node:fs';
import * as path from 'node:path';

export function writeExportJson(outputDir: string, filename: string, data: unknown): string {
  const filePath = path.join(outputDir, filename);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  return filePath;
}
