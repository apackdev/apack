// Writing a scaffold's files, saying which, and the forms of a name a template is rendered with. The templates are files
// under `templates/` (`src/templates.ts`). A file that is there is left as it is; what makes a new one part of the pack is
// written into `pack.ts` or a `feature.ts` by `add/definition.ts`.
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

/** The words of a name, whichever way it joins them: `calendar-events` and `calendarEvents` are "Calendar Events" */
export function toLabel(name: string): string {
  return name
    .replaceAll(/[A-Z]/g, (capital) => `-${capital}`)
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

/** Writes the files that aren't there, by path from the pack's root, and answers which those were */
export function writeNew(root: string, files: Readonly<Record<string, string>>): string[] {
  return Object.entries(files).flatMap(([file, content]) => {
    const target = path.join(root, file);
    if (fs.existsSync(target)) {
      console.warn(`  skip ${file} (already exists)`);
      return [];
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
    return [file];
  });
}

export function logCreated(files: readonly string[]): void {
  for (const file of files) console.log(`  + ${file}`);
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
