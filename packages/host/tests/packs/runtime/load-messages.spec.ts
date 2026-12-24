// What the loader logs of a pack is what `@apackdev/tools/testing` reads to tell whether it came up: a pack without a frontend
// leaves no other sign. The sentences are in one module, and this holds the loader to them.
import './test-host.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { testPack } from '@apackdev/host/testing';
import { onLog } from '@apackdev/sdk/events';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PACK_LAYOUT } from '../../../src/packs/layout.ts';
import { PACK_LOAD_MESSAGES, packRegistered } from '../../../src/packs/load-messages.ts';
import { createPackRegistry } from '../../../src/packs/registry.ts';
import { loadSingleExternalPack, registerExternalPacks } from '../../../src/packs/runtime/loader.ts';
import { reseal, writeBuild } from '../../../src/testing/builds.ts';

const PACK_ID = 'load-messages-pack';
const pack = testPack({ id: PACK_ID });
let logged: string[];
let stopListening: () => void;

beforeEach(() => {
  logged = [];
  stopListening = onLog(({ message }) => void logged.push(message));
});
afterEach(() => stopListening());

it('says that a pack is registered in the sentence the harness waits for', () => {
  expect(registerExternalPacks(createPackRegistry(), [pack])).toEqual([pack]);
  expect(logged).toEqual([packRegistered(PACK_ID, 0)]);
  expect(logged[0].startsWith(PACK_LOAD_MESSAGES.registered)).toBe(true);
});

// The E2E fixture installs a pack before the app it starts has ever run, so nothing has told it which builds that app reads.
// It leaves that to the app, and hears of it like this
it('says that a pack isn’t loaded in one it waits for too', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'load-messages-'));
  try {
    const dir = path.join(root, PACK_ID);
    writeBuild(dir, pack.manifest);
    fs.writeFileSync(path.join(dir, PACK_LAYOUT.snapshot), JSON.stringify({ format: 99 }));
    reseal(dir);
    expect(loadSingleExternalPack(createPackRegistry(), dir)).toEqual({ problem: expect.stringContaining('format 99') });
    const awaited = new RegExp(`(${PACK_LOAD_MESSAGES.notLoaded.join('|')}) ${PACK_ID}\\b`);
    expect(logged).toEqual([expect.stringMatching(awaited)]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
