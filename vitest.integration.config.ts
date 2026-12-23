// The specs of every workspace that start a build, an install or another process, as one vitest. Those of the CLI that
// read the pack the app ships are a suite apart (`packages/apack-cli/vitest.shipped.config.ts`)
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: ['packages/*/vitest.integration.config.ts'],
    // Each keeps more than one core busy with what it starts
    maxWorkers: '50%',
  },
});
