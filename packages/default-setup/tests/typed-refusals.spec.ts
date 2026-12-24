// Typed refusal kinds returned by backend answers when given invalid or missing input (no uncaught defects).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { startApp, takeSystemErrors } from '@apackdev/testing/harness';

describe('typed backend answer refusals', () => {
  it('refuses what threads cannot read with kind "invalid"', async () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-typed-refusals-'));
    const app = await startApp({ systems: ['threads'] });
    try {
      expect(await app.ask('threads', 'import', { directory: emptyDir })).toMatchObject({
        ok: false,
        failure: { kind: 'invalid' },
      });
      expect(await app.ask('threads', 'FORK_THREAD', { threadId: '', messageId: 'm-1' })).toMatchObject({
        ok: false,
        failure: { kind: 'invalid' },
      });
      expect(takeSystemErrors(), 'typed refusals must not report system errors').toEqual([]);
    } finally {
      await app.stop();
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});
