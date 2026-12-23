// How full a session is, read from what the CLI answers to `/context`, which it writes for a person to read.
import type { ContextWindow } from '../../types.ts';

const COUNT = String.raw`([\d,.]+[kKmM]?)`;

/** What it has not filled, which it lists with what fills it */
const NOT_FILLED = new Set(['Free space', 'Autocompact buffer']);

export function windowIn(report: string): ContextWindow | undefined {
  const tokens = new RegExp(String.raw`\*\*Tokens:\*\*\s*${COUNT}\s*/\s*${COUNT}\s*\((\d+)%\)`).exec(report);
  if (!tokens) return undefined;
  const categories = [...report.matchAll(new RegExp(String.raw`\|\s*([^|\n]+?)\s*\|\s*${COUNT}\s*\|\s*([\d.]+)%\s*\|`, 'g'))]
    .map(([, name, count, share]) => ({ name, tokens: countOf(count), percentage: Number(share) }))
    .filter(({ name }) => !NOT_FILLED.has(name));
  const lists = [
    { title: 'Memory files', items: rowsUnder(report, 'Memory Files').map(([, file, count]) => ({ name: file, tokens: countOf(count) })) },
    { title: 'Skills', items: rowsUnder(report, 'Skills').map(([skill, , count]) => ({ name: skill, tokens: countOf(count) })) },
  ].filter(({ items }) => items.length > 0);
  return {
    tokens: countOf(tokens[1]),
    max: countOf(tokens[2]),
    percentage: Number(tokens[3]),
    ...(categories.length > 0 && { categories }),
    ...(lists.length > 0 && { lists }),
  };
}

/** The rows of the table of three columns under a heading, without the two that head it */
function rowsUnder(report: string, heading: string): string[][] {
  const section = new RegExp(String.raw`### ${heading}\b[\s\S]*?(?=###|$)`).exec(report)?.[0] ?? '';
  return [...section.matchAll(/^\|([^|\n]*)\|([^|\n]*)\|([^|\n]*)\|\s*$/gm)].slice(2).map((row) => row.slice(1).map((cell) => cell.trim()));
}

/** A count as the report writes it: `950`, `12.4k`, `1.2M` */
function countOf(text: string): number {
  const scale = { k: 1000, m: 1_000_000 }[text.at(-1)!.toLowerCase()] ?? 1;
  return Math.round(Number.parseFloat(text.replaceAll(',', '')) * scale);
}
