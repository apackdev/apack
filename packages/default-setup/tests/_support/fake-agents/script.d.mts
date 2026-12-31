// The script language as the stand-in for a model reads it (`real-agents/play.ts`), which acts out the same scripts
import type { TurnImage } from '#features/agents/be/provider.ts';

export function scriptIn(text: string): string | undefined;
export function stepsIn(text: string): Array<{ verb: string; words: string }>;
export function fileIn(words: string, cwd: string): { file: string; content: string };
export function questionIn(words: string): { question: string; options: string[] };
export function sightOf(images: readonly TurnImage[], files?: readonly string[]): string;
export function knownOf(words: string, instructions?: string, messages?: readonly string[]): string;
