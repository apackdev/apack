// An installed pack has no node_modules, so each path of the SDK it requires has to come from the app: those that import
// nothing themselves too, and those it only requires once a step of it runs. In a checkout the packages above a pack would
// answer in the app's place, so these are installed outside it.
import './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createPackRegistry } from '../../../src/packs/registry.ts';
import { loadSingleExternalPack } from '../../../src/packs/runtime/loader.ts';
import { writeRunnableBuild } from '../../../src/testing/builds.ts';

let packsDir: string;
beforeEach(() => void (packsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-leaves-'))));
afterEach(() => fs.rmSync(packsDir, { recursive: true, force: true }));

/** The service `found` of a pack that is loaded, `source` being its members */
function serviceOf(source: string): Record<string, () => unknown> {
  const dir = writeRunnableBuild(packsDir, {
    definition: `{ id: 'leaves', name: 'Leaves', features: { notes: defineFeature({ description: 'Notes', services: { found: { ${source} } } }) } }`,
  });
  const pack = loadSingleExternalPack(createPackRegistry(), dir);
  if ('problem' in pack) throw new Error(pack.problem);
  return pack.registration.services!.found as Record<string, () => unknown>;
}

it.each([
  ["require('@apackdev/sdk/cron').validateCronExpression('61 * * * *')", expect.any(String)],
  ["require('@apackdev/sdk/utils/compare-versions').compareVersions('1.1.0', '1.0.0')", 1],
  ["typeof require('@apackdev/sdk/logger').createLogger", 'function'],
])('has %s from the app, long after it was loaded', (call, answer) => {
  expect(serviceOf(`answer: () => ${call}`).answer()).toEqual(answer);
});
