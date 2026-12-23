import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { workerPath } from '#generated/workers.ts';

/** How many words `text` holds, counted by the pack's worker (`apack.json` `build.workers`) */
export async function countWords(text: string): Promise<number> {
  const [words] = (await once(new Worker(workerPath('wordCount'), { workerData: text }), 'message')) as [number];
  return words;
}
