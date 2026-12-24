// Importing a pack's content end to end, as Settings → Application asks for it: a content directory compiled from
// default-setup's own content entries (its prompts and its actions), previewed from its content.json, imported without one of
// its items, then imported again keeping what exists.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { compilePack, describeImportedPack, type PackConfig } from '@apackdev/pack-build';
import type { Pack } from '@apackdev/sdk/define';
import { test, expect } from '@apackdev/testing';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PACK_DIR = path.join(ROOT, 'packages/default-setup');
const RUN = Date.now().toString(36);

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const prompt = (label: string) => `export const meta = { label: ${JSON.stringify(label)}, description: '', inputs: {} };
export function template() {
  return 'Say it';
}
`;
const action = (label: string) => `export const meta = { label: ${JSON.stringify(label)}, description: '', input: {} };
export async function action() {}
`;

/** Compiles default-setup's prompts and actions entries over fresh sources into a content directory */
async function compileContent(work: string): Promise<string> {
  write(path.join(work, 'prompts/taken.ts'), prompt(`E2E Taken ${RUN}`));
  write(path.join(work, 'prompts/skipped.ts'), prompt(`E2E Skipped ${RUN}`));
  write(path.join(work, 'actions/guide.ts'), action(`E2E Guide ${RUN}`));

  const { tsImport } = await import('tsx/esm/api');
  const importModule = (file: string) => tsImport(file, import.meta.url) as Promise<Record<string, unknown>>;
  const { default: pack } = await importModule(path.join(PACK_DIR, 'pack.ts'));
  const { name, sources } = describeImportedPack(PACK_DIR, pack as Pack).content;
  const over = (key: string) => ({ ...sources[key], path: path.relative(PACK_DIR, path.join(work, key)) }) as PackConfig['sources'][string];
  const outputDir = path.join(work, 'compiled');
  const packConfig = { name, sources: { prompts: over('prompts'), actions: over('actions') } };
  await compilePack({ packDir: PACK_DIR, outputDir, packConfig, importModule });
  return outputDir;
}

test('previews a compiled content directory by its content.json and imports the selected items', async ({ app }) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-import-content-'));
  try {
    const directory = await compileContent(work);
    expect(await app.ask('host/packs', 'previewContent', { directory })).toEqual({
      ok: true,
      value: expect.objectContaining({
        content: {
          actions: [{ key: `E2E Guide ${RUN}` }],
          prompts: [{ key: `E2E Skipped ${RUN}` }, { key: `E2E Taken ${RUN}` }],
        },
        unavailable: [],
      }),
    });

    const importContent = (mode?: string) =>
      app.ask('host/packs', 'importContent', { directory, include: { actions: null, prompts: [`E2E Taken ${RUN}`] }, mode });
    expect(await importContent()).toMatchObject({
      ok: true,
      value: {
        result: { prompts: { created: 1, updated: 0, skipped: 0 }, actions: { created: 1, updated: 0, skipped: 0 } },
        errors: [],
      },
    });

    // The same items again, keeping what exists: every imported row is found
    expect(await importContent('keep-existing')).toMatchObject({
      value: { result: { prompts: { created: 0, updated: 0, skipped: 1 }, actions: { created: 0, updated: 0, skipped: 1 } } },
    });
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
