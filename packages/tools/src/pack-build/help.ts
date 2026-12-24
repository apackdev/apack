// The help articles of a pack, compiled from the Markdown files in its help folder: an installed pack has neither the files
// nor what reads them.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { HelpDocument } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { Nodes, Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toMarkdown } from 'mdast-util-to-markdown';
import { GUIDE_FILE, parseMarkdownFile } from './content/markdown-tree.ts';

export interface CompiledHelp {
  readonly articles: readonly HelpDocument[];
  /** What has to change before they are right, each a sentence that names the file from the pack's root */
  readonly problems: readonly string[];
}

/** An article that was read. Where its links lead is known once each was */
interface ReadArticle {
  readonly file: string;
  readonly tree: Root;
  readonly article: Omit<HelpDocument, 'body'>;
}

const ARTICLE_ID = /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/;

/** Compiles the articles in `folder`, which is from the pack's root */
export function compileHelp(root: string, folder: string, pack: { readonly id: string; readonly features: object }): CompiledHelp {
  const dir = path.join(root, folder);
  // One that isn't there has nothing in it to be wrong: that it has to be is said of every path of a definition
  const files = fs.existsSync(dir) ? [...filesIn(dir)] : [];
  const problems: string[] = [];
  const named = (file: string, from = root) => path.relative(from, file).split(path.sep).join('/');

  const read = files.flatMap((file): ReadArticle[] => {
    const wrong = (what: string) => problems.push(`${named(file)} ${what}`);
    if (fs.lstatSync(file).isSymbolicLink()) {
      wrong("is a symbolic link, which isn't followed");
      return [];
    }
    let parsed: ReturnType<typeof parseMarkdownFile>;
    try {
      parsed = parseMarkdownFile(fs.readFileSync(file, 'utf8'), named(file));
    } catch (error) {
      problems.push(errorMessage(error));
      return [];
    }
    const { id = named(file, dir).slice(0, -'.md'.length), order, features } = parsed.frontmatter;
    const isOfThePack = (feature: unknown) => typeof feature === 'string' && Object.hasOwn(pack.features, feature);
    if (typeof id !== 'string' || !ARTICLE_ID.test(id)) wrong('has an `id` that is none, as getting-started is one');
    if (order !== undefined && !Number.isFinite(order)) wrong('has an `order` that is no number');
    if (features !== undefined && !(Array.isArray(features) && features.every(isOfThePack))) {
      wrong('has `features` that are no list of features of the pack');
    }
    const tree = fromMarkdown(parsed.body);
    const title = takeTitle(tree);
    if (!title) wrong('has to begin with its title, as "# Getting started" is one');
    const article = { id, title, ...(features !== undefined && { features }), ...(order !== undefined && { order }) };
    return [{ file, tree, article: article as ReadArticle['article'] }];
  });

  const ids = read.map(({ article }) => article.id);
  for (const [at, { file, article }] of read.entries()) {
    const first = ids.indexOf(article.id);
    if (first < at) problems.push(`${named(file)} has the id "${article.id}", and so has ${named(read[first].file)}`);
  }

  const idOf = new Map(read.map(({ file, article }) => [file, article.id]));
  const articles = read.map(({ file, tree, article }): HelpDocument => {
    // To an address that the viewer takes for a safe one, and the app for that of an article. The parser tells a link from
    // an example of one in code
    rewriteLinks(tree, (href) => {
      const [target, fragment] = href.split('#', 2);
      if (!target.endsWith('.md') || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) return href;
      const linked = path.resolve(path.dirname(file), decodeURIComponent(target));
      if (!files.includes(linked)) problems.push(`${named(file)} links to ${href}, which is no article of the pack`);
      const id = encodeURIComponent(idOf.get(linked) ?? '');
      return `https://help.apack.invalid/${encodeURIComponent(pack.id)}/${id}${fragment ? `#${fragment}` : ''}`;
    });
    return { ...article, body: toMarkdown(tree).trim() };
  });
  return { articles, problems };
}

/** The articles' files under `dir`, by name, and every link among them */
function* filesIn(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* filesIn(file);
    else if (entry.isSymbolicLink() || (entry.isFile() && entry.name.endsWith('.md') && entry.name !== GUIDE_FILE)) yield file;
  }
}

/** Takes the title out of an article's text, which the app shows above it. Empty where it doesn't begin with one */
function takeTitle(tree: Root): string {
  const [first] = tree.children;
  if (first?.type !== 'heading' || first.depth !== 1) return '';
  tree.children.shift();
  return textOf(first).trim();
}

function textOf(node: Nodes): string {
  if (node.type === 'html') return '';
  if ('value' in node) return node.value;
  if ('children' in node) return node.children.map(textOf).join('');
  return node.type === 'image' ? (node.alt ?? '') : '';
}

function rewriteLinks(node: Nodes, rewrite: (href: string) => string): void {
  if (node.type === 'link' || node.type === 'definition') node.url = rewrite(node.url);
  if ('children' in node) node.children.forEach((child) => rewriteLinks(child, rewrite));
}
