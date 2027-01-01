// How full a session is, read from what the CLI answers to `/context`, which it writes for a person to read.
import type { ContextWindow } from '../../types.ts';

/** A count as the report writes it: `950`, `12.4k`, `1.2M`; and where it says it only roughly, `~480` or `< 20` */
const COUNT = String.raw`[~<]?\s*(\d[\d,.]*[kKmM]?)`;

/** What it has not filled, which it lists with what fills it */
const NOT_FILLED = new Set(['Free space', 'Autocompact buffer']);

/** What it lists one by one, in the order it does, each with the column that the names of them are in */
const LISTS = [
  { heading: 'Custom Agents', title: 'Custom agents', nameIn: 0 },
  { heading: 'Memory Files', title: 'Memory files', nameIn: 1 },
  { heading: 'Skills', title: 'Skills', nameIn: 0 },
] as const;

export function windowIn(report: string): ContextWindow | undefined {
  const tokens = new RegExp(String.raw`\*\*Tokens:\*\*\s*${COUNT}\s*/\s*${COUNT}\s*\((\d+)%\)`).exec(report);
  if (!tokens) return undefined;
  const categories = [...report.matchAll(new RegExp(String.raw`\|\s*([^|\n]+?)\s*\|\s*${COUNT}\s*\|\s*([\d.]+)%\s*\|`, 'g'))]
    .map(([, name, count, share]) => ({ name, tokens: countOf(count), percentage: Number(share) }))
    .filter(({ name }) => !NOT_FILLED.has(name));
  const lists = LISTS.map(({ heading, title, nameIn }) => ({
    title,
    items: rowsUnder(report, heading).map((row) => ({ name: row[nameIn], tokens: row[2] })),
  })).filter(({ items }) => items.length > 0);
  return {
    tokens: countOf(tokens[1]),
    max: countOf(tokens[2]),
    percentage: Number(tokens[3]),
    ...(categories.length > 0 && { categories }),
    ...(lists.length > 0 && { lists }),
  };
}

/** The rows of the table under a heading, whose third column is a count. What heads it has none */
function rowsUnder(report: string, heading: string): Array<[string, string, tokens: number]> {
  const section = new RegExp(String.raw`### ${heading}\b[\s\S]*?(?=###|$)`).exec(report)?.[0] ?? '';
  const rows = section.matchAll(new RegExp(String.raw`^\|([^|\n]*)\|([^|\n]*)\|\s*${COUNT}\s*\|\s*$`, 'gm'));
  return [...rows].map(([, one, other, count]) => [one.trim(), other.trim(), countOf(count)]);
}

/** The number that a count with its scale is: `12.4k` */
function countOf(text: string): number {
  const scale = { k: 1000, m: 1_000_000 }[text.at(-1)!.toLowerCase()] ?? 1;
  return Math.round(Number.parseFloat(text.replaceAll(',', '')) * scale);
}
