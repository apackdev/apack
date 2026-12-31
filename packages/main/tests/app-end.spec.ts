// How the processes of an app go once that has quit, with real ones. That Chromium has written everything by then is in
// `tests/e2e/app-integration/restart.spec.ts`.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Starts an app that has quit, and answers how its process went once both have gone: by which signal, or with which status */
async function endOf(helper: 'waits' | 'works'): Promise<string | number> {
  const app = spawn(process.execPath, [join(import.meta.dirname, 'quitting-app.ts'), helper], { stdio: ['ignore', 'pipe', 'inherit'] });
  // The helper has the app's output too, which closes when nobody has it any more
  const [status, signal] = await once(app, 'close');
  return status ?? signal;
}

describe.skipIf(process.platform !== 'darwin')('an app that has quit', () => {
  it.concurrent('is ended with its helpers when all of them only wait', async () => {
    expect(await endOf('waits')).toBe('SIGKILL');
  });

  it.concurrent('goes by itself while a helper that it waits for works', async () => {
    expect(await endOf('works')).toBe(0);
  });
});
