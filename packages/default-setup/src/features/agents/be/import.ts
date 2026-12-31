// Threads made of the sessions an agent has, which each then goes on with.
import * as path from 'node:path';
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { eachAtMost } from './at-most.ts';
import type { AgentProvider, SessionSummary } from './provider.ts';
import { sessionsOfThreads, startThreadWith } from './sessions.ts';

const logger = createLogger('agents');

/** What a thread made of a session is tagged with */
const TAG = 'imported';

export interface Imported {
  threads: IdOf[];
  /** How many had a thread already */
  known: number;
  failed: number;
}

export interface ImportOptions {
  signal: AbortSignal;
  /** Hears how many there are to make a thread of, before the first is made */
  onFound?(count: number): void;
}

/** Makes a thread of each of these sessions of an agent's that is of none. One nothing was said in is left out */
export async function importSessions(
  agent: AgentProvider,
  sessions: readonly SessionSummary[],
  { signal, onFound }: ImportOptions,
): Promise<Imported> {
  const taken = sessionsOfThreads(agent);
  const fresh = sessions.filter(({ ref }) => !taken.has(ref));
  onFound?.(fresh.length);

  let failed = 0;
  const made = await eachAtMost(8, fresh, async ({ ref, title, cwd }) => {
    if (signal.aborted) return [];
    try {
      const session = await agent.sessions.read(ref);
      if (!session || session.turns.length === 0) return [];
      const topic = cwd ? `[${path.basename(cwd)}] ${title}` : title;
      return [transact(() => startThreadWith(agent, { ...session, cwd: session.cwd ?? cwd }, topic, [TAG]))];
    } catch (error) {
      failed++;
      logger.warn(`a session of ${agent.name} could not be imported`, { session: ref, error: errorMessage(error) });
      return [];
    }
  });
  return { threads: made.flat(), known: sessions.length - fresh.length, failed };
}
