import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';

const SCRIPT = path.resolve(__dirname, '..', '..', '..', '..', 'build', 'prod', 'verify-node-modules.mjs');

let tmp: string | undefined;
afterEach(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

function pkg(dir: string, manifest: Record<string, unknown>) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
}

async function verify(app: string, workspace: string): Promise<{ code: number; output: string }> {
  try {
    return { code: 0, output: (await execFileWhileWorking(process.execPath, [SCRIPT, app, workspace])).stdout };
  } catch (err: any) {
    return { code: err.code ?? 1, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

describe('verify-node-modules.mjs', () => {
  it("fails when the bundled CLI's dependencies or a platform binary are missing from the app", async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-node-modules-'));
    const app = path.join(tmp, 'app');
    const workspace = path.join(tmp, 'workspace');
    pkg(app, { name: 'app' });
    pkg(path.join(app, 'node_modules', 'esbuild'), {
      name: 'esbuild',
      optionalDependencies: { '@esbuild/darwin-arm64': '1.0.0', '@esbuild/win32-x64': '1.0.0' },
    });
    pkg(path.join(app, 'packages', 'apack-cli', 'dist', 'package'), {
      name: '@apackdev/cli',
      dependencies: { vite: '^7', esbuild: '^0.25' },
    });
    pkg(path.join(workspace, 'node_modules', '@esbuild', 'darwin-arm64'), { name: '@esbuild/darwin-arm64' });

    const result = await verify(app, workspace);
    expect(result.code).toBe(1);
    expect(result.output).toContain('packages/apack-cli/dist/package → vite');
    expect(result.output).toContain('node_modules/esbuild → @esbuild/darwin-arm64 (optional, installed for this platform)');
    expect(result.output).not.toContain('win32-x64');

    pkg(path.join(app, 'node_modules', 'vite'), { name: 'vite' });
    pkg(path.join(app, 'node_modules', '@esbuild', 'darwin-arm64'), { name: '@esbuild/darwin-arm64' });
    expect(await verify(app, workspace)).toMatchObject({ code: 0 });
  });

  // The bundle has no node_modules of its own beside it, so it runs on whatever esbuild is at the top of the app's: Vite's,
  // once more packages ask for that one than for the bundle's
  it('fails when the bundled CLI would run on another version than it was built with', async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-node-modules-'));
    const app = path.join(tmp, 'app');
    const workspace = path.join(tmp, 'workspace');
    const bundle = path.join('packages', 'apack-cli', 'dist', 'package');
    pkg(app, { name: 'app' });
    pkg(path.join(app, bundle), { name: '@apackdev/cli', dependencies: { ajv: '^8', esbuild: '^0.25' } });
    pkg(path.join(app, 'node_modules', 'ajv'), { name: 'ajv', version: '8.20.0' });
    pkg(path.join(app, 'node_modules', 'esbuild'), { name: 'esbuild', version: '0.28.2' });
    // npm keeps ajv beside the package here, where an older one that a tool asks for is at the top
    pkg(path.join(workspace, 'node_modules', 'ajv'), { name: 'ajv', version: '6.14.0' });
    pkg(path.join(workspace, 'packages', 'apack-cli', 'node_modules', 'ajv'), { name: 'ajv', version: '8.20.0' });
    pkg(path.join(workspace, 'node_modules', 'esbuild'), { name: 'esbuild', version: '0.25.12' });

    const result = await verify(app, workspace);
    expect(result.code).toBe(1);
    expect(result.output).toContain('packages/apack-cli/dist/package → esbuild 0.28.2, and it was built with 0.25.12');
    expect(result.output).not.toContain('ajv');

    pkg(path.join(app, 'node_modules', 'esbuild'), { name: 'esbuild', version: '0.25.12' });
    expect(await verify(app, workspace)).toMatchObject({ code: 0 });
  });

  // One SDK loads one EARS only if the app holds one: a second copy, here nested under a package that declared its own,
  // fails the packaged app; a link to the one copy does not count as another
  it('fails when the app holds two copies of EARS or of elmdb', async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-node-modules-'));
    const app = path.join(tmp, 'app');
    pkg(app, { name: 'app' });
    pkg(path.join(app, 'node_modules', '@elmdb', 'ears'), { name: '@elmdb/ears', dependencies: { elmdb: '0.0.0' } });
    pkg(path.join(app, 'node_modules', 'elmdb'), { name: 'elmdb' });
    pkg(path.join(app, 'node_modules', '@apackdev', 'sdk'), { name: '@apackdev/sdk', dependencies: { '@elmdb/ears': '0.0.0' } });
    fs.mkdirSync(path.join(app, 'packages', 'server', 'node_modules', '@elmdb'), { recursive: true });
    fs.symlinkSync(
      path.join(app, 'node_modules', '@elmdb', 'ears'),
      path.join(app, 'packages', 'server', 'node_modules', '@elmdb', 'ears'),
      'dir',
    );
    expect(await verify(app, tmp)).toMatchObject({ code: 0 });

    pkg(path.join(app, 'node_modules', '@apackdev', 'sdk', 'node_modules', '@elmdb', 'ears'), { name: '@elmdb/ears' });
    pkg(path.join(app, 'node_modules', '@apackdev', 'sdk', 'node_modules', 'elmdb'), { name: 'elmdb' });
    const result = await verify(app, tmp);
    expect(result.code).toBe(1);
    expect(result.output).toContain(
      '@elmdb/ears is installed 2 times (node_modules/@apackdev/sdk/node_modules/@elmdb/ears, node_modules/@elmdb/ears, packages/server/node_modules/@elmdb/ears)',
    );
    expect(result.output).toContain('elmdb is installed 2 times (node_modules/@apackdev/sdk/node_modules/elmdb, node_modules/elmdb)');
  });
});
