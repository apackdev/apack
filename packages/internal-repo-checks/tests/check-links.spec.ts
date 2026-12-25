import { describe, expect, it } from 'vitest';
import { deadLinks, inventedSamples, missingScripts, repositoryOf, staleSamples, type Scripts } from '../../../scripts/check-links.ts';

describe('what a document sends its reader to', () => {
  const FILES: Record<string, string> = {
    'README.md': '# Ours\n',
    'docs/guide.md': '# Guide\n\n## Set up — once\n\n## `run()`, and [why](why.md)\n\n## Notes\n\n## Notes\n\n```md\n## Sample\n```\n',
    'docs/my file.md': '',
    'packages/ui/src/Button.vue': '',
    'packages/ui/banner.png': '',
  };
  const dead = (text: string): string[] => {
    const files: Record<string, string> = { ...FILES, 'docs/page.md': text };
    return deadLinks(
      'docs/page.md',
      repositoryOf(Object.keys(files), (file) => files[file]!),
    ).map((found) => found.replace('docs/page.md:', ''));
  };

  it('finds what is there, however the link is written', () => {
    expect(dead('[a](guide.md) [b](./guide.md "Guide") [c](../README.md#ours) [d](../packages/ui/) [e](..) [f](my%20file.md)')).toEqual([]);
    expect(dead('[a](guide.md#set-up--once) [b](guide.md#run-and-why) [c](guide.md#notes-1) [d](#here)\n\n# Here')).toEqual([]);
    expect(dead('![a](../packages/ui/banner.png) <img alt="b" src="../packages/ui/banner.png" />\n\n[c]: guide.md')).toEqual([]);
  });

  it('reports a file that is not, with its line', () => {
    expect(dead('text\n[a](gone.md)\n[`b`](../packages/ui/src/Gone.vue#L3) [c](Guide.md)')).toEqual([
      '2: gone.md: no such file',
      '3: ../packages/ui/src/Gone.vue#L3: no such file',
      '3: Guide.md: no such file',
    ]);
    expect(dead('![a](gone.png)\n<img src="gone.svg">\n\n[c]: gone.md')).toEqual([
      '1: gone.png: no such file',
      '2: gone.svg: no such file',
      '4: gone.md: no such file',
    ]);
  });

  it('reports a heading that is not, and takes none from an example', () => {
    expect(dead('[a](guide.md#set-up-once) [b](guide.md#sample) [c](guide.md#notes-2) [d](#here)')).toEqual([
      '1: guide.md#set-up-once: no such heading',
      '1: guide.md#sample: no such heading',
      '1: guide.md#notes-2: no such heading',
      '1: #here: no such heading',
    ]);
  });

  it('leaves alone what is no link of ours', () => {
    expect(
      dead('[a](https://example.com/x.md) [b](mailto:a@example.com) `[c](gone.md)`\n\n```md\n[d](gone.md)\n```\n\n[^1]: A note'),
    ).toEqual([]);
  });

  describe('a sample that names its file', () => {
    const SOURCE = "import { a } from 'a';\n\nexport const one = {\n  a,\n  b: 2,\n};\n\nexport const two = 2;\n";
    const stale = (sample: string): string[] => {
      const files: Record<string, string> = { 'packs/one.ts': SOURCE, 'docs/page.md': `# Page\n\n${sample}\n` };
      return staleSamples(
        'docs/page.md',
        repositoryOf(Object.keys(files), (file) => files[file]!),
      );
    };
    const fence = (...lines: string[]) => ['```ts', ...lines, '```'].join('\n');

    it('is as the file has it, but for what it says it leaves out', () => {
      expect(stale(fence('// packs/one.ts', 'export const one = {', '  a,', '  b: 2,', '};'))).toEqual([]);
      expect(stale(fence('// packs/one.ts', 'export const one = {', '  // …', '  b: 2,', '};', '// …', 'export const two = 2;'))).toEqual(
        [],
      );
      expect(stale(fence('// packs/one.ts', '// …', 'export const two = 2;'))).toEqual([]);
    });

    it('is reported where the file says something else, leaves something out, or has it in another order', () => {
      const at = 'docs/page.md:3: packs/one.ts: not there as it is shown, from';
      expect(stale(fence('// packs/one.ts', 'export const two = 3;'))).toEqual([`${at} “export const two = 3;” on`]);
      expect(stale(fence('// packs/one.ts', 'export const one = {', '  b: 2,', '};'))).toEqual([`${at} “b: 2,” on`]);
      expect(stale(fence('// packs/one.ts', 'export const two = 2;', '// …', '  a,'))).toEqual([`${at} “a,” on`]);
      // The end of a line isn't the line
      expect(stale(fence('// packs/one.ts', 'const two = 2;'))).toEqual([`${at} “const two = 2;” on`]);
    });

    it('is reported when the file is gone, and one that names no file is an example', () => {
      expect(stale(fence('// packs/gone.ts', 'a'))).toEqual(['docs/page.md:3: packs/gone.ts: no such file']);
      expect(stale(fence('// Says something of one.ts', 'a'))).toEqual([]);
    });
  });

  it('reports a sample that names no file, in the guide that invents none', () => {
    const text = '```ts\n// packs/one.ts\na\n```\n\n```bash\nnpm test\n```\n\n```vue\n<p />\n```\n';
    expect(inventedSamples('docs/guide.md', text)).toEqual(['docs/guide.md:10: a sample that names no file']);
  });

  it('reports a command for a script that isn’t there: in the workspace it names, or in any where it names none', () => {
    const scripts: Scripts = new Map([
      ['apack', ['check']],
      ['@app/ui', ['test', 'build']],
      ['packages/ui', ['test', 'build']],
    ]);
    const text = 'npm test -w @app/ui, npm run build -w packages/ui, npm run gone -w @app/ui, npm test -w @app/gone, npm run x -w <pack>';
    expect(missingScripts('a.md', text, scripts)).toEqual([
      'a.md: npm run gone -w @app/ui: no such script',
      'a.md: npm test -w @app/gone: no such script',
    ]);
    const without = 'npm run check, npm run build, npm test, npm run gone, npm run build:gone, npm run typecheck:*, npm run <script>';
    expect(missingScripts('a.md', without, scripts)).toEqual([
      'a.md: npm run gone: no such script',
      'a.md: npm run build:gone: no such script',
    ]);
  });
});
