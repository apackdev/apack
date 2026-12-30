// Plays the cases of the agents with the programs that are installed on this Mac, and keeps what was said:
// `npm run record:agents`. Whoever runs it decides to: no check does, and no other run starts either program.
import { defineConfig } from 'vitest/config';
import { definePackTestConfig } from '@apackdev/tools/testing/vitest';

const { cacheDir, plugins, test } = await definePackTestConfig({ dataDirPrefix: 'default-setup-recording-' });
const specs = 'tests/features/agents/be';

export default defineConfig({
  cacheDir,
  plugins,
  test: {
    ...test,
    name: 'record:agents',
    include: [`${specs}/providers.spec.ts`, `${specs}/providers/{claude-code,codex}.spec.ts`, `${specs}/questions.recording.ts`],
    globalSetup: [...test!.globalSetup!, './tests/_support/real-agents/start.ts'],
    maxWorkers: 2,
    // A program may well wait for good, for something that no script gives it. The case is failed soon then, but keeps its
    // place among those that may run at once, of which there are five unless this says so: after as many, none would begin
    provide: { 'apack.idleMs': 30_000 },
    maxConcurrency: 1_000,
  },
});
