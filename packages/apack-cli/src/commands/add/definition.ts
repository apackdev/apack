// Writing into what defines a pack: the object `pack.ts` gives `definePack`, or a `feature.ts` gives `defineFeature`. Its
// author edits these files too, so what is added goes where it belongs and the rest stays as it was written.
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { PACK_FILE } from '@apackdev/pack-format';

/** An object that was on one line stays on it up to here */
const LINE_WIDTH = 120;

/** A `pack.ts` or `feature.ts` that is being added to. Nothing is on disk before `save` */
export interface Definition {
  /** From the pack's root */
  readonly file: string;
  /** What is written at `at`, such as `['content', 'commands']`, or nothing */
  read(at: readonly string[]): ts.Expression | undefined;
  /**
   * Adds `name` to the object at `at`, and that object where there is none yet. `code` is its value, left out where that
   * goes by the same name. Refuses a name that is there
   */
  add(at: readonly string[], name: string, code?: string): void;
  /** Adds `item` to the list `name`, and that list where there is none yet. Refuses one that is there */
  append(name: string, item: string): void;
  /** Imports `name` from the pack's module `module` */
  import(name: string, module: string): void;
  save(): void;
}

export function openDefinition(root: string, file: string): Definition {
  let text = fs.readFileSync(path.join(root, file), 'utf8');
  const parse = () => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

  const fromElsewhere = (name: string, value: ts.Expression) =>
    new Error(`${file} takes its \`${name}\` from elsewhere (\`${value.getText()}\`), so add this one there yourself`);

  /** The object at `at` as far as it is written, and the names from there on that are not */
  function follow(at: readonly string[]): { object: ts.ObjectLiteralExpression; missing: readonly string[] } {
    let object = definitionIn(parse());
    if (!object)
      throw new Error(`${file} doesn't say what it defines in one object, \`define…({ … })\`, so nothing can be added to it here`);
    for (const [depth, name] of at.entries()) {
      const value = valueOf(object, name);
      if (!value) return { object, missing: at.slice(depth) };
      if (!ts.isObjectLiteralExpression(value)) throw fromElsewhere(name, value);
      object = value;
    }
    return { object, missing: [] };
  }

  return {
    file,
    read(at) {
      const { object, missing } = follow(at.slice(0, -1));
      return missing.length > 0 ? undefined : valueOf(object, at.at(-1)!);
    },
    add(at, name, code) {
      const { object, missing } = follow(at);
      if (missing.length === 0 && valueOf(object, name)) throw new Error(`${file} already has ${[...at, name].join('.')}`);
      const part = code === undefined ? name : `${keyOf(name)}: ${code}`;
      text = withPart(
        text,
        object,
        missing.reduceRight((inner, key) => `${keyOf(key)}: ${enclosed([inner], '{}')}`, part),
      );
    },
    append(name, item) {
      const { object } = follow([]);
      const list = valueOf(object, name);
      if (!list) {
        text = withPart(text, object, `${keyOf(name)}: ${enclosed([item], '[]')}`);
        return;
      }
      if (!ts.isArrayLiteralExpression(list)) throw fromElsewhere(name, list);
      if (list.elements.some((element) => element.getText() === item)) throw new Error(`${file} already lists ${item} in its \`${name}\``);
      text = withPart(text, list, item);
    },
    import(name, module) {
      const from = path.posix.relative(path.posix.dirname(file), module);
      const line = `import { ${name} } from '${from.startsWith('.') ? from : `./${from}`}';`;
      const last = parse().statements.findLast(ts.isImportDeclaration);
      text = last ? `${text.slice(0, last.end)}\n${line}${text.slice(last.end)}` : `${line}\n\n${text}`;
    },
    save: () => fs.writeFileSync(path.join(root, file), text),
  };
}

/** The feature something is added to: the one asked for, or the pack's first */
export function openFeature(root: string, asked: string | undefined): Definition & { readonly id: string } {
  const listed = openDefinition(root, PACK_FILE).read(['features']);
  const ids = listed && ts.isObjectLiteralExpression(listed) ? listed.properties.flatMap((part) => nameOf(part) ?? []) : [];
  const id = asked ?? ids[0];
  if (id === undefined) {
    throw new Error('This pack has no feature yet to add this to. Add one first: apack pack add feature <name> --description "<purpose>"');
  }
  if (!ids.includes(id)) throw new Error(`${PACK_FILE} lists no feature "${id}". It has: ${ids.join(', ') || 'none'}`);
  return { ...openDefinition(root, `src/features/${id}/feature.ts`), id };
}

/**
 * The folder `pack.ts` names at `at`, such as `['content', 'actions']`, from the pack's root. A pack that names none gets
 * `folder`, and a `pack.ts` that does: what isn't named is never read.
 */
export function folderAt(root: string, at: readonly string[], folder: string): { folder: string; added: boolean } {
  const pack = openDefinition(root, PACK_FILE);
  const said = pack.read(at);
  if (said) {
    const written = ts.isObjectLiteralExpression(said) ? valueOf(said, 'path') : said;
    if (!written || !ts.isStringLiteralLike(written)) {
      throw new Error(`${PACK_FILE} doesn't write out where its ${at.at(-1)} are, so write this one there yourself`);
    }
    return { folder: path.posix.normalize(written.text), added: false };
  }
  pack.add(at.slice(0, -1), at.at(-1)!, `'./${folder}'`);
  pack.save();
  return { folder, added: true };
}

/** The folder the pack keeps its content of this kind in */
export const contentFolder = (root: string, kind: string) => folderAt(root, ['content', kind], `src/content/${kind}`);

/** `text` as code. Its line breaks, quotes and backslashes are escaped */
export const quoted = (text: string): string => `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;

const definitionIn = (node: ts.Node): ts.ObjectLiteralExpression | undefined =>
  ts.isCallExpression(node)
  && /^define(?:Pack|Feature)$/.test(node.expression.getText())
  && node.arguments[0]
  && ts.isObjectLiteralExpression(node.arguments[0])
    ? node.arguments[0]
    : ts.forEachChild(node, definitionIn);

const nameOf = ({ name }: ts.ObjectLiteralElementLike): string | undefined =>
  name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;

function valueOf(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  const part = object.properties.find((candidate) => nameOf(candidate) === name);
  if (!part) return undefined;
  if (ts.isPropertyAssignment(part)) return part.initializer;
  if (ts.isShorthandPropertyAssignment(part)) return part.name;
  throw new Error(`\`${name}\` is written as a function, so nothing can be added to it`);
}

const keyOf = (name: string): string => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : `'${name}'`);

const indented = (code: string, by: string): string => code.replaceAll(/^(?=.)/gm, by);

/** `parts` in brackets, on one line where that is short enough after `before` characters */
function enclosed(parts: readonly string[], [open, close]: '{}' | '[]', before = 0, indent = ''): string {
  const space = open === '{' ? ' ' : '';
  const line = `${open}${space}${parts.join(', ')}${space}${close}`;
  if (!line.includes('\n') && before + line.length <= LINE_WIDTH) return line;
  return `${open}\n${parts.map((part) => `${indented(part, `${indent}  `)},\n`).join('')}${indent}${close}`;
}

/** `text` with `part` last in `holder` */
function withPart(text: string, holder: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, part: string): string {
  const start = holder.getStart();
  const lineStart = text.lastIndexOf('\n', start) + 1;
  const indent = /^\s*/.exec(text.slice(lineStart, start))![0];
  const [parts, brackets]: [ts.NodeArray<ts.Node>, '{}' | '[]'] = ts.isArrayLiteralExpression(holder)
    ? [holder.elements, '[]']
    : [holder.properties, '{}'];
  if (!holder.getText().includes('\n')) {
    const all = [...parts.map((each) => each.getText()), part];
    return text.slice(0, start) + enclosed(all, brackets, start - lineStart, indent) + text.slice(holder.end);
  }
  if (parts.length === 0) {
    return `${text.slice(0, holder.end - 1).trimEnd()}\n${indented(part, `${indent}  `)},\n${indent}${text.slice(holder.end - 1)}`;
  }
  // After what is said of the last part on its line
  const comment = /^[^\S\n]*(?:\/\/.*|\/\*.*\*\/)?/.exec(text.slice(parts.end))![0].trimEnd();
  const rest = text.slice(parts.end + comment.length);
  return [
    text.slice(0, parts.end) + (parts.hasTrailingComma ? '' : ',') + comment,
    `${indented(part, `${indent}  `)},${rest.startsWith('\n') ? '' : `\n${indent}`}${rest.replace(/^[^\S\n]+/, '')}`,
  ].join('\n');
}
