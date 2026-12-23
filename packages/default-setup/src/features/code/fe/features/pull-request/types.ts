import type { GitStatusFile } from '@apackdev/git';

export interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'folder';
  status?: GitStatusFile['status'];
  children?: TreeNode[];
  fileCount?: number;
}
