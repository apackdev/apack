// What the agents are at that ends with the app: what `settleTurns` fails, or takes back, when it next starts
import { query } from '#generated/ears.ts';
import { providerOf } from './providers/index.ts';
import { sessionById, turnsIn, turnsLostOnQuit } from './repository.ts';

export const agentsUnderWay = (): string[] =>
  [...turnsLostOnQuit(), ...turnsIn('queued')].map(({ thread, session }) => {
    const topic = query.ids(thread).ofType('Thread').first(['topic'])?.topic;
    return `${providerOf(sessionById(session)!.provider).name} in “${topic || 'Untitled thread'}”`;
  });
