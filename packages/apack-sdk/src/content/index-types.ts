import type { PackContentPreviewItem } from '../framework/preview-types.ts';

/** `content.json` in the compiled directory: what each content key holds */
export interface ContentIndex {
  version: 1;
  /** The pack that compiled the content: the content keys it writes name it, so two packs' items never share an entity */
  packId: string;
  entries: ContentIndexEntry[];
}

export interface ContentIndexEntry {
  key: string;
  /** Written into the database (a compile-only entry is read by pack code instead) */
  written: boolean;
  /** Fields that name a record: include sets and previews use the first */
  identity?: string[];
  count: number;
  /** Top-level items, named as include sets name them */
  items: PackContentPreviewItem[];
}
