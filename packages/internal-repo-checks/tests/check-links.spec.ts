import { describe, expect, it } from 'vitest';
import { deadLinks, missingScripts, repositoryOf, type Scripts } from '../../../scripts/check-links.ts';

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

  it('reports a command whose workspace has no such script', () => {
    const scripts: Scripts = new Map([
      ['@app/ui', ['test', 'build']],
      ['packages/ui', ['test', 'build']],
    ]);
    const text = 'npm test -w @app/ui, npm run build -w packages/ui, npm run gone -w @app/ui, npm test -w @app/gone, npm run x -w <pack>';
    expect(missingScripts('a.md', text, scripts)).toEqual([
      'a.md: npm run gone -w @app/ui: no such script',
      'a.md: npm test -w @app/gone: no such script',
    ]);
  });
});
