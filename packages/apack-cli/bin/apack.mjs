#!/usr/bin/env node
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A global, Homebrew or app-bundled `apack` defers to the @apackdev/cli the current project
// pins, so every pack builds with the CLI version it was written against.
function projectCli() {
  try {
    const projectPkg = createRequire(path.join(process.cwd(), 'noop.js')).resolve('@apackdev/cli/package.json');
    const projectDir = realpathSync(path.dirname(projectPkg));
    const ownDir = realpathSync(path.dirname(import.meta.dirname));
    return projectDir === ownDir ? null : path.join(projectDir, 'bin', 'apack.mjs');
  } catch {
    return null;
  }
}

const handoff = projectCli();
if (handoff) {
  await import(pathToFileURL(handoff).href);
} else {
  const bundle = new URL('../dist/cli.js', import.meta.url);
  const bundled = existsSync(bundle);
  if (!bundled) {
    // A checkout runs the CLI's TypeScript as it is. A pack's modules have a loader of their own, in either mode
    // (`src/build/pack-modules.ts`).
    const { register } = await import('tsx/esm/api');
    register();
    // Registered after tsx, so it runs first and tsx resolves with the conditions it sets. Only this process: the
    // children it starts for pack code (the Playwright runner, the app) have the condition stripped from NODE_OPTIONS.
    const { register: registerHooks } = await import('node:module');
    registerHooks(new URL('./source-hooks.mjs', import.meta.url), {
      data: { checkout: new URL('../../../', import.meta.url).href },
    });
    const { assertSourceResolution } = await import('@apackdev/host/build/source-resolution');
    assertSourceResolution((specifier) => fileURLToPath(import.meta.resolve(specifier)), 'The apack CLI');
  }
  await import(bundled ? bundle.href : '../src/index.ts');
}
