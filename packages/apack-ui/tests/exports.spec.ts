import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeEntries, computeExports, findComponentsWithoutEntry } from '../scripts/exports.ts';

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
      'src/design/button.ts',
      'src/design/button.vue',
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
      'design/button': 'src/design/button.ts',
    });
  });
});

describe('computeExports', () => {
  it('uses ordered package specifiers and targets independent of filesystem separators', () => {
    write('src/design/buttonA.ts');
    write('src/design/button/child.ts');
    const exports = computeExports(path.join(root, 'src'));
    expect(Object.keys(exports)).toEqual(['./package.json', './design/button/child', './design/buttonA']);
    expect(exports['./design/button/child']).toEqual({
      '@apackdev/source': './src/design/button/child.ts',
      types: './dist/design/button/child.d.ts',
      default: './dist/design/button/child.js',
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

describe('findComponentsWithoutEntry', () => {
  it('reports components imported from outside @apackdev/ui without a published entry', () => {
    write('src/design/button.vue');
    write('src/design/button.ts');
    write('src/design/dialog.vue');
    write('src/internal/Panel.vue');
    write('src/internal/Panel.ts');
    write(
      'consumer/app.ts',
      [
        "import Button from '@apackdev/ui/design/button';",
        "import Dialog from '@apackdev/ui/design/dialog';",
        "import Panel from '@apackdev/ui/internal/Panel';",
        // The component itself, not its entry module
        "import Dialog2 from '@apackdev/ui/design/dialog.vue';",
        "import Button2 from '@apackdev/ui/design/button.vue';",
      ].join('\n'),
    );
    expect(findComponentsWithoutEntry([path.join(root, 'consumer')], path.join(root, 'src')).map((line) => line.split(': ')[1])).toEqual([
      '@apackdev/ui/design/dialog',
      '@apackdev/ui/internal/Panel',
      '@apackdev/ui/design/dialog.vue',
    ]);
  });
});
