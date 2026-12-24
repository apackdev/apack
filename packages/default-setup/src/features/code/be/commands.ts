// What is asked of the Code surface's own part: files and what is in them.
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
};
