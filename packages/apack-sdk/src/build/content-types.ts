import type { ContentItem } from '../content/item-types.ts';
import type { ContentFormat } from '../define/pack.ts';

/** What the head of a file of default-setup's `src/content/actions` says. Goes with the last of those, and `PromptMeta` with them */
export interface ActionMeta {
  label: string;
  description?: string;
  category?: string;
  input: Record<string, object>;
  output?: unknown;
}

export interface PromptMeta {
  label: string;
  description?: string;
  category?: string;
  inputs: Record<string, object>;
  outputSchema?: unknown;
}

export interface ValidationError {
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/** Where a field's value comes from in a markdown item */
export type ContentFieldSource = 'body' | 'filename' | 'path' | `frontmatter.${string}`;

/** What one field holds of a Markdown file or folder */
export interface ContentFieldSpec {
  readonly from: ContentFieldSource;
  /** What it holds where the file doesn't say. `filename` stands for the file's own name */
  readonly default?: unknown;
  /** Whatever is there is taken as text: YAML reads an unquoted 2024 as a number */
  readonly type?: 'string';
}

/** What the folders of a tree of Markdown files become */
export interface ContentTreeSpec {
  /** The file that speaks for the folder it is in (`index.md`) */
  readonly branch?: string;
  /** The entity a folder becomes, where that isn't the one a file does */
  readonly branchEntity?: string;
  /** The relation from a folder to each thing in it: `contains`, unless this names another */
  readonly relKind?: string;
}

/** A markdown file or directory, as `compileMarkdownTree` reads it */
export interface MarkdownItem {
  /** A directory (whose own file, if any, gives its frontmatter and body) or a markdown file */
  kind: 'branch' | 'leaf';
  /** The file or directory name, without `.md` */
  filename: string;
  /** `filename` with dashes turned into spaces */
  displayName: string;
  /** Path relative to the walked directory, with `/` separators */
  path: string;
  frontmatter: Record<string, unknown>;
  /** The markdown after the frontmatter block (the whole file when it has none) */
  body: string;
  /** The file's full text; empty for a directory without its own file */
  text: string;
  children: MarkdownItem[];
}

export interface MarkdownTreeOptions {
  /** A directory's own file (e.g. `index.md`, `_meta.md`). Without it, directories carry no frontmatter or body. */
  branch?: string;
  /** Walk subdirectories. Default true; false reads only the directory's markdown files. */
  recursive?: boolean;
  /** A subdirectory (relative, `/` separators) copied as media rather than read as content: the format's `media` */
  media?: string;
}

/** What a pack's own compiler of content (`ContentFormat`, `compile`) receives */
export interface ContentCompileContext {
  key: string;
  /** Absolute path of the entry's `path` */
  path: string;
  packDir: string;
  format: ContentFormat;
  /** Walks a markdown directory and parses YAML frontmatter using the pack compiler's built-in walker. */
  compileMarkdownTree: (dir: string, options?: MarkdownTreeOptions) => MarkdownItem[];
}

export type ContentCompilerModule = (context: ContentCompileContext) => ContentItem[] | Promise<ContentItem[]>;
