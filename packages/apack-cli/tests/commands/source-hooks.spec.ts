import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';

/** Which of a checkout's importers the CLI's source-mode resolve hooks give the @apackdev packages' source */
const HOOKS = pathToFileURL(path.resolve(__dirname, '..', '..', 'bin', 'source-hooks.mjs')).href;

const MANIFEST = JSON.stringify({
  name: '@apackdev/sdk',
  type: 'module',
  exports: { '.': { '@apackdev/source': './src/index.js', default: './dist/index.js' } },
});

let root: string;
let checkout: string;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function link(target: string, from: string): void {
  fs.mkdirSync(path.join(from, 'node_modules', '@apackdev'), { recursive: true });
  fs.symlinkSync(target, path.join(from, 'node_modules', '@apackdev', 'sdk'), 'dir');
}

/** What @apackdev/sdk resolves to for a module in `dir`, in a Node process with the hooks registered */
async function resolveWithHooks(dir: string, options: { nodeOptions?: string } = {}): Promise<string> {
  const script = [
    "import { register } from 'node:module';",
    `register(${JSON.stringify(HOOKS)}, { data: { checkout: ${JSON.stringify(pathToFileURL(checkout).href + '/')} } });`,
    "process.stdout.write(import.meta.resolve('@apackdev/sdk'));",
  ].join('\n');
  const { stdout: url } = await execFileWhileWorking(process.execPath, ['--input-type=module', '-e', script], {
    cwd: dir,
    env: { PATH: process.env.PATH, ...(options.nodeOptions && { NODE_OPTIONS: options.nodeOptions }) },
  });
  return path.relative(root, new URL(url).pathname);
}

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-source-hooks-')));
  checkout = path.join(root, 'checkout');
  const workspaceSdk = path.join(checkout, 'packages', 'apack-sdk');
  write(path.join(workspaceSdk, 'package.json'), MANIFEST);
  write(path.join(workspaceSdk, 'src', 'index.js'), 'export {};');
  write(path.join(workspaceSdk, 'dist', 'index.js'), 'export {};');
  link(workspaceSdk, checkout);
  for (const importer of ['packages/apack-cli/src', 'packages/apack-ui/dist', 'packages/shipped-pack/src', 'tests/packs/fixture']) {
    fs.mkdirSync(path.join(checkout, importer), { recursive: true });
  }

  // A pack with an SDK npm installed, which holds a src too, so only what the hooks do keeps it on dist
  const installed = path.join(root, 'installed-pack', 'node_modules', '@apackdev', 'sdk');
  write(path.join(installed, 'package.json'), MANIFEST);
  write(path.join(installed, 'src', 'index.js'), 'export {};');
  write(path.join(installed, 'dist', 'index.js'), 'export {};');
  // A pack outside the checkout linked to its workspace SDK
  fs.mkdirSync(path.join(root, 'linked-pack'));
  link(workspaceSdk, path.join(root, 'linked-pack'));
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const SOURCE = 'checkout/packages/apack-sdk/src/index.js';
const BUILT = 'checkout/packages/apack-sdk/dist/index.js';

describe('CLI source hooks', () => {
  it("give the CLI's own code the workspace packages' source", async () => {
    expect(await resolveWithHooks(path.join(checkout, 'packages/apack-cli/src'))).toBe(SOURCE);
  });

  it.each(['packages/shipped-pack/src', 'tests/packs/fixture'])('leave a pack of the checkout, in %s, on their dist', async (pack) => {
    expect(await resolveWithHooks(path.join(checkout, pack))).toBe(BUILT);
  });

  it('leave a pack linked to the checkout on their dist', async () => {
    expect(await resolveWithHooks(path.join(root, 'linked-pack'))).toBe(BUILT);
  });

  it('leave a built package on the dist of the others', async () => {
    expect(await resolveWithHooks(path.join(checkout, 'packages/apack-ui/dist'))).toBe(BUILT);
  });

  it('leave an installed package on its own dist', async () => {
    expect(await resolveWithHooks(path.join(root, 'installed-pack'))).toBe('installed-pack/node_modules/@apackdev/sdk/dist/index.js');
  });

  it('keep a pack on dist in a process whose NODE_OPTIONS sets the source condition', async () => {
    const nodeOptions = '--conditions=@apackdev/source';
    expect(await resolveWithHooks(path.join(checkout, 'packages/shipped-pack/src'), { nodeOptions })).toBe(BUILT);
    expect(await resolveWithHooks(path.join(checkout, 'packages/apack-cli/src'), { nodeOptions })).toBe(SOURCE);
  });
});
