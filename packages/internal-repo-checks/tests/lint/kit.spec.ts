// What eslint holds every screen to (`scripts/lint/kit.ts`, with the rules of `scripts/lint/theme-classes.ts`), over
// components as `lint:check` reads them, and the list of the screens it leaves out.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ESLint, Linter } from 'eslint';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { apack } from '../../../../scripts/lint/index.ts';
import { kitLint, NOT_ON_THE_KIT } from '../../../../scripts/lint/kit.ts';

const SCREEN = 'packages/renderer/src/views/Screen.vue';
const KIT = 'packages/apack-ui/src/design/Thing.vue';

const config = defineConfigWithVueTs(vueTsConfigs.base, ...kitLint(apack, []), {
  // A file says which rules it is excused from, and most of those are not among these
  linterOptions: { reportUnusedDisableDirectives: 'off' },
});

/** What is reported of a file, each by the rule and what the rule calls it */
function problems(text: string, file = SCREEN): string[] {
  return new Linter({ cwd: REPO_ROOT })
    .verify(text, config as Linter.Config[], { filename: file })
    .map(({ ruleId, messageId, message }) => {
      expect(ruleId, message).not.toBeNull();
      return ruleId!.startsWith('apack/') ? messageId! : ruleId!;
    });
}

const screen = (template: string, script = '', rest = '') =>
  `<template>${template}</template>\n<script setup lang="ts">\n${script}\n</script>\n${rest}`;

describe('a class', () => {
  it.each([
    ["Tailwind's own gray", 'text-neutral-400', 'color'],
    ['white', 'bg-white/10', 'color'],
    ['a colour under the pointer', 'hover:bg-blue-600', 'color'],
    ['a colour written out', 'bg-[#1e1e1e]', 'color'],
    ['a shadow with a colour written out', 'shadow-[0_1px_2px_rgb(0_0_0/0.4)]', 'color'],
    ['a variable that is no token', 'text-[rgb(var(--acent))]', 'color'],
    ['a misspelled token', 'bg-acent', 'unknown'],
    ['a shade between two grays', 'ring-neutral-750/20', 'color'],
    ['one that stands for nothing', 'panel-header', 'unknown'],
    ["Tailwind's own text size", 'text-2xl', 'scale'],
    ["Tailwind's own layer", 'z-50', 'scale'],
    ["Tailwind's own duration", 'duration-200', 'scale'],
    ["Tailwind's own shadow", 'shadow-lg', 'scale'],
    ['one theme', 'dark:bg-raised', 'dark'],
  ])('is refused for %s', (_what, name, problem) => {
    expect(problems(screen(`<p class="flex ${name}" />`))).toEqual([problem]);
  });

  it.each([
    'bg-raised text-fg-muted border-line-strong ring-accent/50 divide-line',
    'text-[rgb(var(--syntax-string))] bg-[rgb(var(--shadow)/0.5)]',
    'text-2xs z-popover duration-fast shadow-popover h-header',
    'group peer/name group-hover:text-fg peer-checked/name:bg-accent',
    'grid grid-cols-[1fr_auto] w-[372px] -mt-px !p-0 motion-reduce:transition-none',
    '[mask-image:linear-gradient(black,transparent)]',
  ])('is taken: %s', (names) => {
    expect(problems(screen(`<p class="${names}" />`))).toEqual([]);
  });

  it.each([
    ['a condition', `isOn ? 'bg-black' : 'bg-white'`, 2],
    ['what follows a condition', `isOn && 'bg-black'`, 1],
    ['a list', `['bg-black', isOn || 'bg-white']`, 2],
    ['the names of an object', `{ 'bg-black': isOn, blink: isOff }`, 2],
    ['a text with a place in it', '`bg-black ${isOn} tiptap-${mode} bg-white`', 2],
    ['a constant', 'LOOK', 1],
    ['one of the lists of a constant', 'LOOKS[state]', 2],
    ['a list a constant has under a name', 'KINDS[state].class', 2],
    ['what is computed', 'computedLook', 1],
    ['what a function gives', 'lookOf(state)', 1],
  ])('is read in %s', (_what, expression, count) => {
    const script = `
      const LOOK = 'blink';
      const LOOKS = { on: 'blink', off: 'blonk' } as const;
      const KINDS = { on: { class: 'blink', label: 'Turned on' }, off: { class: 'blonk', label: 'Turned off' } };
      const computedLook = computed(() => (isOn.value ? 'blink' : undefined));
      const lookOf = (state: string) => { return state === 'open' ? 'blink' : ''; };`;
    expect(problems(screen(`<p :class="${expression.replaceAll('"', '&quot;')}" />`, script))).toHaveLength(count);
  });

  it('is read in every attribute that hands classes on', () => {
    expect(problems(screen('<Popover content-class="bg-black" :panelClass="[\'bg-white\']" />'))).toEqual(['color', 'color']);
  });

  it('is read in the lists a script keeps, and in no other text', () => {
    const lists = "export const ROW = 'flex h-7 items-center bg-neutral-800';";
    const others = "export const NAMES = ['text-input', 'Sign-in block', 'a well-known table', 'src/z-50.ts'];";
    expect(problems(lists, 'packages/renderer/src/views/row.ts')).toEqual(['color']);
    expect(problems(others, 'packages/renderer/src/views/row.ts')).toEqual([]);
  });

  it('is not what a condition compares, or a function is given', () => {
    expect(problems(screen(`<p :class="[mode === 'edit' && 'flex', sizeOf('huge')]" />`))).toEqual([]);
  });

  it("may be the component's own, or the text editor's", () => {
    expect(problems(screen('<p class="pulse reference-pill" />', '', '<style scoped>.pulse { opacity: 0.5 }</style>'))).toEqual([]);
  });
});

describe('a colour in a style', () => {
  it.each([
    ['a block', screen('<p />', '', '<style scoped>.a { color: #fff; border: 1px solid rgba(0, 0, 0, 0.5) }</style>'), 2],
    ['an attribute', screen('<p style="color: white" />'), 1],
    ['a bound one', screen(`<p :style="{ color: 'rgb(0 0 0)' }" />`), 1],
  ])('is refused in %s', (_where, text, count) => {
    expect(problems(text)).toEqual(Array.from({ length: count }, () => 'color'));
  });

  it('is taken from a token', () => {
    const style = '<style scoped>.a { color: rgb(var(--fg) / 0.5); mask: linear-gradient(black, transparent) }</style>';
    expect(problems(screen('<p :style="{ color: `rgb(var(--tag-${tag}))`, width: `${width}px` }" />', '', style))).toEqual([]);
  });
});

describe('a control', () => {
  it.each(['<button />', '<select />', '<input />', '<textarea />'])('is drawn by the kit and not with %s', (element) => {
    expect(problems(screen(element))).toEqual(['vue/no-restricted-html-elements']);
    expect(problems(screen(element), KIT)).toEqual([]);
  });

  it("is the kit's component of the same name", () => {
    expect(problems(screen('<Button>Go</Button><Select label="Model" />'))).toEqual([]);
  });

  it('is built on another library in the kit alone', () => {
    const text = screen('<p />', "import { DialogRoot } from 'reka-ui';");
    expect(problems(text)).toEqual(['no-restricted-imports']);
    expect(problems(text, KIT)).toEqual([]);
  });
});

it('imports the icons it draws and not all there are', () => {
  for (const imported of ['{ icons }', '* as Lucide']) {
    const text = screen('<p />', `import ${imported} from 'lucide-vue-next';`);
    expect(problems(text), imported).toEqual(['no-restricted-imports']);
    expect(problems(text, KIT), imported).toEqual(['no-restricted-imports']);
  }
  expect(problems(screen('<X />', "import { X } from 'lucide-vue-next';"))).toEqual([]);
});

it("asks through the shell and not with the browser's dialogs", () => {
  expect(problems(screen('<p />', "window.confirm('Sure?'); alert('Done');"))).toEqual(['no-alert', 'no-alert']);
  expect(problems(screen('<p />', "import { confirm } from '@apackdev/sdk/fe';\nvoid confirm({ title: 'Sure?' });"))).toEqual([]);
});

it.each([
  ['another language', '<style scoped lang="scss">.a { .b { opacity: 0.5 } }</style>', 'vue/block-lang'],
  ['a module', '<style module>.a { opacity: 0.5 }</style>', 'vue/enforce-style-attribute'],
  ['the whole window', '<style>.a { opacity: 0.5 }</style>', 'vue/enforce-style-attribute'],
])('writes no styles in %s', (_what, style, rule) => {
  expect(problems(screen('<p />', '', style))).toEqual([rule]);
});

describe('the screens that are left out', () => {
  const leftOut = Object.values(NOT_ON_THE_KIT).flat();

  it.each(leftOut)('are drawn another way: %s', (pattern) => {
    const files = fs.globSync(pattern, { cwd: REPO_ROOT }).filter((file) => /\.(?:vue|ts)$/.test(file) && !file.includes('/be/'));
    const read = (file: string) => fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    expect(
      files.some((file) => problems(read(file), file).length > 0),
      'All of it passes now, so take it out of NOT_ON_THE_KIT (scripts/lint/kit.ts), which holds it to that',
    ).toBe(true);
  });

  it('are the only ones that eslint leaves out', async () => {
    const eslint = new ESLint({ cwd: REPO_ROOT });
    const isHeld = async (file: string) => 'apack/theme-classes' in ((await eslint.calculateConfigForFile(file)) as Linter.Config).rules!;
    expect(await isHeld(SCREEN)).toBe(true);
    for (const pattern of leftOut) expect(await isHeld(pattern.replace('**', 'Screen.vue')), pattern).toBe(false);
  });
});
