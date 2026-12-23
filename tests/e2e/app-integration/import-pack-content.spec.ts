// Importing a pack's content end to end, as Settings → Application asks for it: a content directory compiled from
// default-setup's own content entries (a notes markdown tree and its commands, the SDK's document compiler), previewed
// from its content.json, imported without one of its items, then imported again keeping what exists. The imported
// document's image, which the API copies into its media folder, loads through main's media:// protocol.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildPackConfigFromManifest, compilePack } from '@apackdev/pack-build';
import type { PackManifest } from '@apackdev/pack-format';
import { test, expect } from '@apackdev/testing';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PACK_DIR = path.join(ROOT, 'packages/default-setup');
const RUN = Date.now().toString(36);
const PIC = `e2e-pic-${RUN}.png`;
// A 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** Compiles default-setup's notes and commands entries over fresh sources into a content directory */
async function compileContent(work: string): Promise<string> {
  write(path.join(work, 'notes/e2e-plan/index.md'), `---\ntitle: E2E Plan ${RUN}\ntype: tasklist\n---\nThe plan.\n`);
  write(path.join(work, 'notes/e2e-plan/first-step.md'), `---\ntitle: E2E Step ${RUN}\ntype: task\n---\nDo it.\n`);
  write(path.join(work, 'notes/e2e-skipped.md'), `---\ntitle: E2E Skipped ${RUN}\n---\nNot imported.\n`);
  write(path.join(work, 'commands/e2e-guide.md'), `---\nname: "E2E Guide ${RUN}"\ntags: [e2e]\n---\nA guide.\n\n![pic](media/${PIC})\n`);
  fs.mkdirSync(path.join(work, 'commands/media'), { recursive: true });
  fs.writeFileSync(path.join(work, 'commands/media', PIC), PNG);

  const manifest = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'apack.json'), 'utf-8')) as PackManifest;
  const sources = manifest.content!.sources!;
  const entry = (key: string, source: string) => ({ ...(sources[key] as object), path: path.relative(PACK_DIR, source) });
  // Documents are written by an applier the pack registers for a key it declares, and commands is
  // default-setup's one document key
  const pack = {
    ...manifest,
    steps: undefined,
    content: {
      ...manifest.content,
      datasets: undefined,
      sources: { notes: entry('notes', path.join(work, 'notes')), commands: entry('commands', path.join(work, 'commands')) },
    },
  } as PackManifest;
  const outputDir = path.join(work, 'compiled');
  const { tsImport } = await import('tsx/esm/api');
  await compilePack({
    packDir: PACK_DIR,
    outputDir,
    packConfig: await buildPackConfigFromManifest(pack, PACK_DIR),
    importModule: (file) => tsImport(file, import.meta.url) as Promise<Record<string, unknown>>,
  });
  return outputDir;
}

/** Every file under a directory */
function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

test('previews a compiled content directory by its content.json and imports the selected items', async ({ app, appPage, electronApp }) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-import-content-'));
  try {
    const directory = await compileContent(work);
    expect(await app.ask('host/packs', { type: 'previewContent', directory })).toEqual({
      ok: true,
      value: expect.objectContaining({
        content: {
          commands: [{ key: `E2E Guide ${RUN}` }],
          notes: [{ key: `E2E Plan ${RUN}`, childCount: 1 }, { key: `E2E Skipped ${RUN}` }],
        },
        unavailable: [],
      }),
    });

    const importContent = (mode?: string) =>
      app.ask('host/packs', { type: 'importContent', directory, include: { commands: null, notes: [`E2E Plan ${RUN}`] }, mode });
    expect(await importContent()).toMatchObject({
      ok: true,
      value: {
        result: { notes: { created: 2, updated: 0, skipped: 0 }, commands: { created: 1, updated: 0, skipped: 0 } },
        errors: [],
      },
    });

    // The API copied the image into the document's media folder, wherever it keeps media; main serves it from there
    const userData = await electronApp.evaluate(({ app: electron }) => electron.getPath('userData'));
    const copies = filesUnder(userData).filter((file) => path.basename(file) === PIC);
    expect(copies).toHaveLength(1);
    const documentId = path.basename(path.dirname(copies[0]));
    const loaded = await appPage.evaluate(
      (src) =>
        new Promise<{ width: number } | { error: true }>((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ width: img.naturalWidth });
          img.onerror = () => resolve({ error: true });
          img.src = src;
        }),
      `media://${documentId}/${PIC}`,
    );
    expect(loaded).toEqual({ width: 1 });

    // The same items again, keeping what exists: every imported row is found
    expect(await importContent('keep-existing')).toMatchObject({
      value: { result: { notes: { created: 0, updated: 0, skipped: 1 }, commands: { created: 0, updated: 0, skipped: 1 } } },
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
