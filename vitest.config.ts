// The unit specs of every workspace that resolves the others to their source, as one vitest: what `npm run spec` and an
// editor run. `npm run chain` runs each workspace's own, so that a suite runs only when something it reads has changed.
//
// The shipped pack's are not among them. It takes the packages as they are published, and Node's conditions belong to a
// process: in a worker of this vitest its specs would quietly test the source.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { projects: ['packages/*/vitest.config.ts', '!packages/default-setup/vitest.config.ts'] },
});
