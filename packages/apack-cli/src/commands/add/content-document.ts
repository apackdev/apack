// Writing a Markdown document into the pack's content, for the two scaffolds that do: a chat slash command and a document.
// They differ in which content it is and in what the document holds.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/pack-format';
import { contentFolder } from './definition.ts';
import { logCreated, validateName, writeNew } from './write';

/**
 * Writes `body` as a document among the pack's `kind`, and says so. A `folder` nests it, which the app shows as a folder.
 * Answers the document's path, and whether it was written: one that is there is the caller's to add to.
 */
export function writeContentDocument(
  root: string,
  kind: 'documents' | 'commands',
  { name, folder, body }: { name: string; folder?: string; body: string },
): { wrote: boolean; file: string } {
  if (folder) validateName(folder, 'Folder');
  const content = contentFolder(root, kind);
  const file = path.posix.join(content.folder, folder ?? '', `${name}.md`);
  const wrote = !fs.existsSync(path.join(root, file));
  if (wrote) logCreated(writeNew(root, { [file]: body }));
  if (content.added) console.log(`  ~ ${PACK_FILE} (content.${kind})`);
  return { wrote, file };
}
