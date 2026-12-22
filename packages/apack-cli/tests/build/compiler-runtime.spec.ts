import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { readCompilerRuntimeInputs } from '../../src/build/compiler-runtime.ts';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

function fixture() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-runtime-inputs-')));
  roots.push(root);
  const executable = path.join(root, 'MacOS/runtime');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  fs.writeFileSync(executable, 'runtime', { mode: 0o755 });
  return { root, executable };
}

it('identifies runtime bytes independently of the capture location', () => {
  const first = fixture(),
    second = fixture();
  const captured = new Map<string, Buffer>();
  const read = readCompilerRuntimeInputs(first.executable, false, (file, bytes) => captured.set(file.source, bytes));
  expect(read.directory).toBe(path.dirname(first.executable));
  expect(captured.get(first.executable)?.toString()).toBe('runtime');
  expect(readCompilerRuntimeInputs(second.executable, false).hash).toBe(read.hash);
  fs.writeFileSync(first.executable, 'replacement');
  expect(readCompilerRuntimeInputs(first.executable, false).hash).not.toBe(read.hash);
  fs.writeFileSync(first.executable, 'runtime');
  expect(readCompilerRuntimeInputs(first.executable, false).hash).toBe(read.hash);
});

it.skipIf(process.platform !== 'win32').each(['file', 'directory'] as const)(
  'captures Node .local %s participants and invalidates additions',
  (kind) => {
    const { executable } = fixture();
    const initial = readCompilerRuntimeInputs(executable, false).hash;
    const marker = executable + '.local';
    if (kind === 'file') fs.writeFileSync(marker, '');
    else fs.mkdirSync(marker);
    const library = path.join(kind === 'file' ? path.dirname(executable) : marker, 'value.dll');
    fs.writeFileSync(library, 'FIRST');
    const copied = new Map<string, Buffer>();
    const captured = readCompilerRuntimeInputs(executable, false, (file, bytes) => copied.set(file.source, bytes));
    expect(captured.hash).not.toBe(initial);
    expect(copied.get(library)?.toString()).toBe('FIRST');
    fs.writeFileSync(library, 'SECOND');
    expect(readCompilerRuntimeInputs(executable, false).hash).not.toBe(captured.hash);
    fs.writeFileSync(library, 'FIRST');
    expect(readCompilerRuntimeInputs(executable, false).hash).toBe(captured.hash);
    const unrelated = path.join(path.dirname(executable), 'unrelated');
    fs.mkdirSync(unrelated);
    fs.writeFileSync(path.join(unrelated, 'ignored.txt'), 'not a runtime input');
    expect(readCompilerRuntimeInputs(executable, false).hash).toBe(captured.hash);
    fs.writeFileSync(path.join(path.dirname(library), 'later.dll'), 'ADDED');
    expect(readCompilerRuntimeInputs(executable, false).hash).not.toBe(captured.hash);
  },
);

it.skipIf(process.platform === 'win32')('tracks changes to POSIX runtime executable permissions', () => {
  const { executable } = fixture();
  const initial = readCompilerRuntimeInputs(executable, false).hash;
  fs.chmodSync(executable, 0o644);
  expect(readCompilerRuntimeInputs(executable, false).hash).not.toBe(initial);
});

it.skipIf(process.platform !== 'darwin')('includes Electron framework bytes, links and empty directory membership', () => {
  const { root, executable } = fixture();
  const framework = path.join(root, 'Frameworks/Runtime.framework');
  fs.mkdirSync(path.join(framework, 'Versions/A'), { recursive: true });
  fs.writeFileSync(path.join(framework, 'Versions/A/runtime'), 'library');
  fs.symlinkSync('A', path.join(framework, 'Versions/Current'));
  fs.symlinkSync('Versions/Current/runtime', path.join(framework, 'runtime'));
  const initial = readCompilerRuntimeInputs(executable, true);
  expect(initial.directory).toBe(root);
  expect(initial.links).toHaveLength(2);
  fs.writeFileSync(path.join(framework, 'Versions/A/runtime'), 'changed');
  expect(readCompilerRuntimeInputs(executable, true).hash).not.toBe(initial.hash);
  fs.writeFileSync(path.join(framework, 'Versions/A/runtime'), 'library');
  expect(readCompilerRuntimeInputs(executable, true).hash).toBe(initial.hash);
  fs.mkdirSync(path.join(framework, 'empty'));
  expect(readCompilerRuntimeInputs(executable, true).hash).not.toBe(initial.hash);
});

it.skipIf(process.platform !== 'darwin')('captures Electron bundle metadata and sealed resources with the runtime', () => {
  const { root, executable } = fixture();
  const files = ['Info.plist', '_CodeSignature/CodeResources', 'Resources/app.asar'];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file);
  }
  fs.mkdirSync(path.join(root, 'Frameworks'));
  const copied = new Map<string, Buffer>();
  const initial = readCompilerRuntimeInputs(executable, true, (file, bytes) => copied.set(file.source, bytes));
  for (const file of files) {
    const source = path.join(root, file);
    expect(copied.get(source)?.toString()).toBe(file);
    fs.writeFileSync(source, 'CHANGED');
    expect(readCompilerRuntimeInputs(executable, true).hash).not.toBe(initial.hash);
    fs.writeFileSync(source, file);
    expect(readCompilerRuntimeInputs(executable, true).hash).toBe(initial.hash);
  }
});
