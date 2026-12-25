// What compiles the "quick-memos" content: one Memo per line
import * as fs from 'node:fs';
import type { ContentCompileContext, ContentItem } from '@apackdev/sdk/content';

const titleOf = (text: string): string => `Quick: ${text}`;

export function compileQuickMemos({ path }: ContentCompileContext): ContentItem[] {
  return fs
    .readFileSync(path, 'utf-8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => ({ entity: 'Memo', title: titleOf(text), text }));
}
