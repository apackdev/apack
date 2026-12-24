// Writing a page the pack ships: a Markdown file with a front matter, among those of the folder `pack.ts` names as its
// `documents`. A slash command of the chat is one too.
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/pack-format';
import { folderAt } from './definition.ts';
import { logCreated, validateName, writeNew } from './write';

interface PageFile {
  /** The page it goes under, by the name of its file */
  folder?: string;
  /** What is said of it before its text, a line each. What the user typed goes in as JSON, which is YAML too */
  front: readonly string[];
  text: string;
}

/** Writes the page and says so. Answers whether it did: one that is there stays as it is */
export function writePageFile(root: string, name: string, { folder, front, text }: PageFile): boolean {
  if (folder) validateName(folder, 'Folder');
  const pages = folderAt(root, ['documents'], 'src/content/pages');
  const file = path.posix.join(pages.folder, folder ?? '', `${name}.md`);
  const created = writeNew(root, { [file]: ['---', ...front, '---', '', text, ''].join('\n') });
  logCreated(created);
  if (pages.added) console.log(`  ~ ${PACK_FILE} (documents)`);
  return created.length > 0;
}
