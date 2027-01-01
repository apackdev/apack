// Threads for a spec to look at. They are imported as a person imports them, so no agent is started for what they say.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, type AppDriver } from '@apackdev/tools/testing';

export const THREADS = 'default-setup/threads';

export interface StoredThread {
  id: string;
  topic: string;
  /** When it was last used */
  timestamp: number;
  messages: Array<{ sender: 'user' | 'assistant'; timestamp: number; text: string }>;
}

export async function importThreads(app: AppDriver, ...threads: StoredThread[]): Promise<void> {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-threads-'));
  const unsaid = { instructions: '', status: 'Backlog', tags: [], shortCode: '', linkedThreads: [], artifacts: [] };
  try {
    fs.writeFileSync(
      path.join(directory, 'exported-threads.json'),
      JSON.stringify({ version: 1, threads: threads.map((thread) => ({ ...unsaid, ...thread })) }),
    );
    expect(await app.ask(THREADS, 'import', { directory })).toEqual({ ok: true, value: { count: threads.length, errors: [] } });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

/** Shows what was said in a thread, whatever the window shows */
export const openChat = (app: AppDriver, threadId: string): Promise<unknown> =>
  app.sendEvent({ type: 'SEND_TO_SURFACE', surface: THREADS, events: [{ type: 'OPEN_THREAD_CHAT', threadId }] });
