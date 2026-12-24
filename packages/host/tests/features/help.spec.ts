import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { testPack } from '@apackdev/host/testing';
import type { HelpCatalog } from '@apackdev/sdk/framework';
import { writeBuild } from '../../src/testing/builds.ts';
import { registry } from '../packs/runtime/test-host.ts';
import { runHostFeatures } from './host-features.ts';

const packsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-help-'));
const host = runHostFeatures(registry);
afterAll(() => {
  host[Symbol.dispose]();
  fs.rmSync(packsDir, { recursive: true, force: true });
});

const helped = path.join(packsDir, 'helped');
const { manifest } = testPack({ id: 'helped', name: 'Helped', help: './src/help' });
const install = () => {
  writeBuild(helped, manifest, { help: [{ id: 'intro', title: 'Intro', body: 'Body' }] });
  registry.refreshCatalog(packsDir, new Map());
};
const remove = () => {
  fs.rmSync(helped, { recursive: true });
  registry.refreshCatalog(packsDir, new Map());
};

it("shows the packs' help, and shows it again as packs come and go", async () => {
  const followed = host.follow('help', 'catalog');
  await Promise.resolve();
  expect(followed.last()).toEqual({ articles: [] });

  install();
  expect(followed.last()).toEqual({
    articles: [{ packId: 'helped', packName: 'Helped', id: 'intro', title: 'Intro', body: 'Body' }],
  } satisfies HelpCatalog);

  remove();
  expect(followed.last()).toEqual({ articles: [] });

  const shown = followed.updates.length;
  followed.stop();
  install();
  expect(registry.help().articles).toHaveLength(1);
  expect(followed.updates).toHaveLength(shown);
  remove();
});
