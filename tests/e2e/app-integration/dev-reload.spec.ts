// `apack pack dev` and the built-in pack's watcher rebuild a pack and then ask the app to reload it. The reload has to
// leave the pack as a boot would: its runtime pointed at what was built, and what a rebuild changed in it taken in. This asks
// the running app the same, and Pages is what shows it: the page that the pack ships gets another title, and a picture, which
// the API copies into the app's media folder and the window loads through main's `media://`.
//
// The rebuild is modelled on the app's installed copy of the pack, in this worker's own data dir, never on the
// checkout's `packages/default-setup/dist`: that tree is the shipped source other chain steps install and build
// against, and rewriting it in place hands whichever runs beside this one a half-written build. The installed
// copy is app-owned and its shipped source is unchanged, so the reload's refresh leaves it as edited and the
// reload loads it from there.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { test, expect } from '@apackdev/testing';
import { PACK_LAYOUT, readPackBuild, sealPackBuild } from '@apackdev/host/packs';
import { PAGES, rowOf } from '../pages-window.ts';

const PACK_ID = 'default-setup';
const SHIPPED = 'Welcome to apack';
const REBUILT = 'Welcome after a rebuild';
// A 1×1 PNG
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/**
 * The test edits the worker's installed build, which later spec files on this worker's app share, so the restore
 * can't live in the test body: a Playwright timeout rejects the test without unwinding it, and a `finally` left
 * unrun would leave the renamed page in that build. A hook runs either way.
 *
 * **Restoring the files is half of it: the app has to be reloaded onto them.** The window loads a pack's frontend
 * from `pack://<id>/builds/<revision>/`, and the protocol serves a file only while the installed build still has
 * that revision. Put back without a reload, the window keeps the edited build's revision, and every chunk it has not
 * loaded yet is refused: the next spec on this worker to open the code surface found its canvas missing.
 */
const originalFiles = new Map<string, Buffer | undefined>();
let reloadedFrom: { revision: string } | undefined;
test.afterEach(async ({ app, appPage }) => {
  for (const [file, bytes] of originalFiles) {
    if (bytes) fs.writeFileSync(file, bytes);
    else fs.rmSync(file, { force: true });
  }
  originalFiles.clear();
  if (!reloadedFrom) return;
  const { revision } = reloadedFrom;
  reloadedFrom = undefined;
  await app.reloadPack(PACK_ID);
  // A reloaded frontend's stylesheet is linked from the build the window accepted, so this is the window on the
  // restored build rather than the API alone
  await expect
    .poll(
      () => appPage.evaluate((base) => document.querySelector(`link[href^="${base}"]`) !== null, `pack://${PACK_ID}/builds/${revision}/`),
      `the window loads ${PACK_ID} from its restored build`,
    )
    .toBe(true);
});

test('a rebuilt built-in pack reloads with the pages the rebuild changed', async ({ app, appPage, electronApp }) => {
  await app.waitForSurface(PAGES);
  await app.navigate(PAGES);
  await expect(rowOf(appPage, SHIPPED)).toBeVisible();

  // The data dir the fixture made for this worker alone, which main hands the API
  const userDataDir = await electronApp.evaluate(() => process.env.APACK_USER_DATA_DIR);
  expect(userDataDir, 'the app knows its data dir').toBeTruthy();
  const installed = path.join(resolveAppEnvironment({ env: 'test', userDataDir }).packsDir, PACK_ID);
  const page = path.join(installed, PACK_LAYOUT.documentsDir, 'welcome.md');
  const picture = path.join(installed, PACK_LAYOUT.documentsDir, 'media/dot.png');
  const [integrity, manifest] = [PACK_LAYOUT.integrity, PACK_LAYOUT.manifest].map((file) => path.join(installed, file));

  const build = readPackBuild(installed);
  for (const file of [page, picture, integrity, manifest]) {
    originalFiles.set(file, fs.existsSync(file) ? fs.readFileSync(file) : undefined);
  }
  const written = originalFiles.get(page)!.toString();
  expect(written).toContain(`title: ${SHIPPED}\n`);
  fs.writeFileSync(page, `${written.replace(`title: ${SHIPPED}\n`, `title: ${REBUILT}\n`)}\n\n![A dot](media/dot.png)\n`);
  fs.mkdirSync(path.dirname(picture), { recursive: true });
  fs.writeFileSync(picture, PICTURE);
  // Model completed output: a real build seals its changed content before reload can admit it.
  // Preserve the authored declaration and its key order; the parsed snapshot is normalized.
  sealPackBuild(installed, JSON.parse(originalFiles.get(manifest)!.toString()), build.integrity.sdkVersion);

  reloadedFrom = { revision: build.revision };
  await app.reloadPack(PACK_ID);

  await rowOf(appPage, REBUILT).click();
  await expect(rowOf(appPage, SHIPPED)).toHaveCount(0);
  const shown = appPage.getByTestId('page-canvas').getByRole('img', { name: 'A dot' });
  await expect.poll(() => shown.evaluate((picture: HTMLImageElement) => picture.naturalWidth)).toBe(1);
});
