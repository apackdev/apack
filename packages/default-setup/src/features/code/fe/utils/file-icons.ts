import type { Read } from '@apackdev/state';
import { File, FileArchive, FileCode, FileJson, FileText, GitCompare, Image, Terminal, Video } from 'lucide-vue-next';
import type { CodeTab } from '../tabs/tabs.ts';

const codeExtensions = ['js', 'ts', 'jsx', 'tsx', 'vue', 'py', 'java', 'c', 'cpp', 'go', 'rs', 'php', 'rb', 'swift'];
const jsonExtensions = ['json', 'jsonc'];
const archiveExtensions = ['zip', 'tar', 'gz'];
const textExtensions = ['txt', 'md', 'log', 'csv', 'xml', 'yaml', 'yml'];
const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'ico', 'webp'];
const videoExtensions = ['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v'];
export const nativeVideoExtensions = ['mp4', 'webm', 'ogg', 'ogv', 'mov', 'm4v'];

const extensionOf = (path: string): string => path.split('.').at(-1)!.toLowerCase();

export const isVideo = (path: string): boolean => videoExtensions.includes(extensionOf(path));

/** What stands for a file, by what its name ends with */
export function iconOfFile(path: string) {
  const extension = extensionOf(path);
  if (codeExtensions.includes(extension)) return FileCode;
  if (jsonExtensions.includes(extension)) return FileJson;
  if (textExtensions.includes(extension)) return FileText;
  if (imageExtensions.includes(extension)) return Image;
  if (videoExtensions.includes(extension)) return Video;
  if (archiveExtensions.includes(extension)) return FileArchive;
  return File;
}

/** What stands for what a tab shows */
export function iconOfTab(tab: Read<CodeTab>) {
  if (tab.kind === 'terminal') return Terminal;
  if (tab.kind === 'diff' || tab.kind === 'pull-request') return GitCompare;
  return iconOfFile(tab.path);
}
