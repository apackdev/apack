import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeEntries, computeExports } from '../scripts/exports.ts';

/** packages/apack-ui/scripts/exports.ts: which modules @apackdev/ui publishes */
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-ui-exports-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function write(file: string, content = ''): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}

describe('computeEntries', () => {
  it('publishes .ts modules but not specs, tests, declarations or internal modules', () => {
    for (const file of [
      'src/design/Button.ts',
      'src/design/Button.vue',
      'src/composables/useDebounce.ts',
      'src/composables/useDebounce.spec.ts',
      'src/composables/useDebounce.test.ts',
      'src/env.d.ts',
      'src/components/internal/layout.ts',
      'src/components/tiptap/internal/helpers.ts',
    ])
      write(file);
    expect(computeEntries(path.join(root, 'src'))).toEqual({
      'composables/useDebounce': 'src/composables/useDebounce.ts',
      'design/Button': 'src/design/Button.ts',
    });
  });
});

describe('computeExports', () => {
  it('uses ordered package specifiers and targets independent of filesystem separators', () => {
    write('src/design/ButtonA.ts');
    write('src/design/Button/child.ts');
    const exports = computeExports(path.join(root, 'src'));
    expect(Object.keys(exports)).toEqual(['./package.json', './design/Button/child', './design/ButtonA']);
    expect(exports['./design/Button/child']).toEqual({
      '@apackdev/source': './src/design/Button/child.ts',
      types: './dist/design/Button/child.d.ts',
      default: './dist/design/Button/child.js',
    });
  });

  it("publishes a stylesheet at the root of src as it is, and leaves a component's to the component", () => {
    write('src/tokens.css');
    write('src/components/theme.css');
    expect(computeExports(path.join(root, 'src'))).toEqual({
      './package.json': './package.json',
      './tokens.css': { '@apackdev/source': './src/tokens.css', default: './dist/tokens.css' },
    });
  });
});
