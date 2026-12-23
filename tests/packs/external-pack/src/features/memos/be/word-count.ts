import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { workerPath } from '#generated/workers.ts';

/** How many words `text` holds, counted by the pack's worker (`build.workers` in `pack.ts`) */
export async function countWords(text: string): Promise<number> {
  const [words] = (await once(new Worker(workerPath('wordCount'), { workerData: text }), 'message')) as [number];
  return words;
}
