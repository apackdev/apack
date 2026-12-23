// What is asked of the Code surface's own part: files, what is in them, and the actions and prompts it edits in tabs.
import {
  copyFiles,
  createFolder,
  deleteFile,
  findFiles,
  listFolder,
  moveFiles,
  readFile,
  renameFile,
  resolvePath,
  searchFiles,
  waitForChange,
  writeFile,
} from './commands/files.ts';
import { openAction, openPrompt, saveAction, savePrompt } from './commands/scripts.ts';

export const codeCommands = {
  listFolder: listFolder,
  readFile: readFile,
  waitForChange: waitForChange,
  resolvePath: resolvePath,
  writeFile: writeFile,
  createFolder: createFolder,
  deleteFile: deleteFile,
  renameFile: renameFile,
  moveFiles: moveFiles,
  copyFiles: copyFiles,
  findFiles: findFiles,
  searchFiles: searchFiles,

  openAction: openAction,
  saveAction: saveAction,
  openPrompt: openPrompt,
  savePrompt: savePrompt,
};
