// Writing a scaffold's files: create-if-absent, the report of what was created, and the name casings a
// template is rendered with. The templates themselves are files under `templates/`, read through
// `src/templates.ts`. Nothing here rewrites a file that is already there — every scaffold declares what it
// adds in `apack.json` (`add/manifest.ts`), which is a structured write rather than a splice.
//
// One scaffold appends rather than creates, and the line is what a scaffold's unit is: `add command` adds a
// `**name**: placeholder` line to a document's field section (`add/command.ts`), because a command *is* one
// such line and a document per command would be the odd outcome. It appends to a declared list and rewrites
// nothing, which is the same structured write by a different name.
import * as fs from 'node:fs';
import * as path from 'node:path';

export function toPascalCase(name: string): string {
  return name
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
}

export function toCamelCase(name: string): string {
  const pascal = toPascalCase(name);
  return pascal[0].toLowerCase() + pascal.slice(1);
}

export function toLabel(name: string): string {
  return name
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

/** Each hyphen has a word on both sides: the casings above are made from those words, so an empty one has none */
export function validateName(name: string, entity: string): void {
  if (!name) throw new Error(`${entity} name is required`);
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error(`${entity} name must be lowercase alphanumeric with single hyphens between words (e.g. "my-${entity.toLowerCase()}")`);
  }
}

export function writeIfNotExists(filePath: string, content: string): boolean {
  if (fs.existsSync(filePath)) {
    console.warn(`  skip ${path.relative(process.cwd(), filePath)} (already exists)`);
    return false;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return true;
}

export function logCreated(root: string, files: string[]): void {
  for (const f of files) {
    console.log(`  + ${path.relative(root, f)}`);
  }
}

/** The value of `--flag value` or `--flag=value` */
export function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.findIndex((arg) => arg === flag || arg.startsWith(`${flag}=`));
  if (idx === -1) return undefined;
  return args[idx] === flag ? args[idx + 1] : args[idx].slice(flag.length + 1);
}

export function hasFlag(args: string[], flag: string): boolean {
  return args.some((arg) => arg === flag || arg.startsWith(`${flag}=`));
}
