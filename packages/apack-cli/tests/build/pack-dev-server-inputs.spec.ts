// What a pack's dev server treats as its inputs: what changing means restarting it
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { packDevServerInputs } from '../../src/build/fe-bundler.ts';

const roots: string[] = [];
afterEach(() => {
  roots.splice(0).forEach((root) => fs.rmSync(root, { recursive: true, force: true }));
});

function packDirectory(): string {
  const pack = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-dev-server-inputs-'));
  roots.push(pack);
  fs.writeFileSync(path.join(pack, 'apack.json'), JSON.stringify({ id: 'builder', name: 'Builder', version: '1.0.0' }));
  return pack;
}

it('tracks frontend SDK and UI metadata while leaving bundled EARS outside the shared frontend inputs', () => {
  const pack = packDirectory();
  const metadata = (name: string, description: string) => {
    const directory = path.join(pack, 'node_modules', name);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, description, exports: {} }));
  };
  for (const name of ['@apackdev/sdk', '@apackdev/ui', '@elmdb/ears']) metadata(name, 'original');
  const before = packDevServerInputs(pack, undefined);
  metadata('@elmdb/ears', 'changed');
  expect(packDevServerInputs(pack, undefined)).toBe(before);
  metadata('@apackdev/sdk', 'changed');
  const sdkChanged = packDevServerInputs(pack, undefined);
  expect(sdkChanged).not.toBe(before);
  metadata('@apackdev/ui', 'changed');
  expect(packDevServerInputs(pack, undefined)).not.toBe(sdkChanged);
});
