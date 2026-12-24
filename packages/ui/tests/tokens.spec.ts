// @vitest-environment jsdom
import * as fs from 'node:fs';
import * as path from 'node:path';
import postcss, { type Root, type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import Highlight from '../src/design/Highlight.vue';
import Tree from '../src/design/Tree.vue';
import { uiTailwindPreset } from '../src/tailwind-preset.ts';
import { AA, contrast, over, type Rgb } from './_support/contrast.ts';

/** `src/tokens.css` and the classes that read it: every text colour reads in both themes, and every name leads somewhere */
const SRC = path.join(import.meta.dirname, '..', 'src');

type Tokens = Record<string, Rgb>;

const stylesheet = postcss.parse(fs.readFileSync(path.join(SRC, 'tokens.css'), 'utf-8'));

function tokensOf(sheet: Root, selector: string): Tokens {
  const tokens: Tokens = {};
  sheet.walkRules(selector, (rule: Rule) =>
    rule.walkDecls(/^--/, (declaration) => {
      const channels = declaration.value.split(' ').map(Number);
      expect(channels, declaration.toString()).toHaveLength(3);
      tokens[declaration.prop.slice(2)] = channels as Rgb;
    }),
  );
  return tokens;
}

const dark = tokensOf(stylesheet, ':root');
const themes = { dark, light: tokensOf(stylesheet, "[data-theme='light']") };

afterEach(unmountAll);

const TONES = ['accent', 'success', 'warning', 'danger', 'info'];
const TAGS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => `tag-${number}`);

describe('the contrast helper', () => {
  it('gives WCAG its own answers', () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrast([118, 118, 118], [255, 255, 255])).toBeCloseTo(4.54, 2);
  });
});

it('gives both themes the same names', () => {
  expect(Object.keys(themes.light)).toEqual(Object.keys(dark));
});

describe.each(Object.entries(themes))('the %s theme', (_name, tokens) => {
  /** Every colour whose name says it is written with, so a new one is held to the rule by being named */
  const written = Object.keys(tokens).filter((name) => /^(?:fg$|fg-(?!on-)|tag-|syntax-)|-text$/.test(name));

  it.each(['surface', 'raised', 'base', 'overlay', 'sunken'])('writes every text colour readably on %s', (ground) => {
    expect(written).toEqual(expect.arrayContaining(['fg', 'fg-muted', 'fg-subtle', 'danger-text', 'tag-9', 'syntax-comment']));
    const unreadable = written.filter((name) => contrast(tokens[name], tokens[ground]) < AA);
    expect(unreadable).toEqual([]);
  });

  it('keeps every text readable on a row under the pointer, and on a selected one', () => {
    /** What a selected row has another shade of */
    const onSelected: Record<string, string> = {};
    stylesheet.walkRules('.bg-selected', (rule) =>
      rule.walkDecls((declaration) => void (onSelected[declaration.prop.slice(2)] = /^var\(--(.+)\)$/.exec(declaration.value)![1])),
    );
    for (const name of ['fg', 'fg-muted', 'fg-subtle']) expect(contrast(tokens[name], tokens.hover), name).toBeGreaterThanOrEqual(AA);
    for (const name of ['fg', 'fg-muted', 'fg-subtle', ...TONES.map((tone) => `${tone}-text`), ...TAGS]) {
      expect(contrast(tokens[onSelected[name] ?? name], tokens.selected), name).toBeGreaterThanOrEqual(AA);
    }
  });

  it.each(['surface', 'raised'])('reads a tone and a tag on its own tint over %s', (ground) => {
    for (const tone of TONES) {
      expect(contrast(tokens[`${tone}-text`], over(tokens[tone], 0.1, tokens[ground])), tone).toBeGreaterThanOrEqual(AA);
    }
    for (const tag of TAGS) expect(contrast(tokens[tag], over(tokens[tag], 0.1, tokens[ground])), tag).toBeGreaterThanOrEqual(AA);
  });

  it('reads what is written on a filled tone', () => {
    for (const tone of TONES) expect(contrast(tokens['fg-on-accent'], tokens[tone]), tone).toBeGreaterThanOrEqual(AA);
  });

  it('reads what was searched for where it is marked, in a text as quiet as any', async () => {
    await mount(Highlight, { text: 'Restore terminals', query: 'terminals' });
    const classes = document.querySelector('mark')!.className;
    const written = tokens[/\btext-([\w-]+)/.exec(classes)![1]];
    const [, tone, share] = /\bbg-([\w-]+)\/(\d+)/.exec(classes)!;
    for (const ground of ['surface', 'raised', 'base', 'overlay', 'sunken', 'hover', 'selected']) {
      expect(contrast(written, over(tokens[tone], Number(share) / 100, tokens[ground])), ground).toBeGreaterThanOrEqual(AA);
    }
  });

  it('reads the name of a row that is drawn faint', async () => {
    await mount(Tree, { label: 'Tasks', nodes: [{ id: 'read', name: 'Read the tables', isFaint: true, data: undefined }] });
    const row = document.querySelector('[role="treeitem"]')!;
    let name: Element | undefined;
    for (const element of row.querySelectorAll('*')) if (element.textContent === 'Read the tables') name = element;
    /** How much of its color is left by all that it is in */
    let share = 1;
    let written: string | undefined;
    for (let at: Element | null = name!; at; at = at.parentElement) {
      const classes = at.className.split(' ');
      share *= Number(classes.find((one) => one.startsWith('opacity-'))?.slice('opacity-'.length) ?? 100) / 100;
      written ??= classes.map((one) => one.replace(/^text-/, '')).find((one) => one in tokens);
    }
    for (const ground of ['surface', 'raised', 'base', 'overlay', 'sunken']) {
      expect(contrast(over(tokens[written!], share, tokens[ground]), tokens[ground]), ground).toBeGreaterThanOrEqual(AA);
    }
  });

  it('sets a filled control apart from what it stands on', () => {
    for (const tone of TONES) expect(contrast(tokens[tone], tokens.surface), tone).toBeGreaterThanOrEqual(3);
  });
});

/** The rules Tailwind makes of `classes` with the preset */
async function cssOf(classes: string[]): Promise<Root> {
  const config = { presets: [uiTailwindPreset], content: [{ raw: classes.join('\n') }], corePlugins: { preflight: false } };
  const result = await postcss([tailwindcss(config)]).process('@tailwind utilities', { from: undefined });
  return result.root as Root;
}

/** One of each kind of name that Tailwind has and the app doesn't */
const TAILWINDS_OWN = ['bg-neutral-800', 'text-white', 'border-blue-500', 'text-2xl', 'z-50', 'duration-200', 'shadow-lg'];

describe('the preset', () => {
  let css: Root;
  const declarations = (selector: string) => {
    const found: Record<string, string> = {};
    css.walkRules(selector, (rule) => rule.walkDecls((declaration) => void (found[declaration.prop] = declaration.value)));
    return found;
  };
  beforeAll(async () => {
    css = await cssOf([
      'text-base',
      'text-danger',
      'bg-danger',
      'bg-danger/10',
      'shadow-popover',
      'border-line',
      'text-fg-muted',
      'transition-colors',
      'dark:hidden',
      ...TAILWINDS_OWN,
    ]);
  });

  it('names no variable the stylesheet does not set', () => {
    const named = [...JSON.stringify(uiTailwindPreset).matchAll(/var\(--([\w-]+)\)/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((name) => !(name in dark))).toEqual([]);
  });

  it.each(TAILWINDS_OWN)("makes no CSS of a name that is Tailwind's own: %s", (name) => {
    expect(declarations(`.${name}`)).toEqual({});
  });

  it('gives a change that names no duration one', () => {
    expect(declarations('.transition-colors')['transition-duration']).toBe('150ms');
  });

  it("takes `dark:` for the window's theme, and not for the machine's", () => {
    const hidden: unknown[] = [];
    css.walkRules(/dark/, (rule) => void hidden.push([rule.selector, rule.parent?.type]));
    expect(hidden).toEqual([[String.raw`.dark\:hidden:where([data-theme="dark"], [data-theme="dark"] *)`, 'root']]);
  });

  it('takes a size by its name, and no colour with it', () => {
    expect(Object.keys(declarations('.text-base')).sort()).toEqual(['font-size', 'line-height']);
    expect(Object.keys(declarations('.shadow-popover'))).not.toContain('--tw-shadow-color');
  });

  it('writes a tone in the shade that reads, and fills with the tone itself', () => {
    expect(declarations('.text-danger').color).toContain('var(--danger-text)');
    expect(declarations('.bg-danger')['background-color']).toContain('var(--danger)');
    expect(declarations(String.raw`.bg-danger\/10`)['background-color']).toBe('rgb(var(--danger) / 0.1)');
  });

  // The window has a stylesheet and each pack one of its own, and of two rules that are as strong the last one loaded wins
  it.each([
    ['a class with a width', 'one without', '@lg:flex-row', 'flex-col', 'row'],
    ['a wider one', 'a narrower', '@xl:flex-col-reverse', '@lg:flex-row-reverse', 'column-reverse'],
    ['one with a state', 'the widest', 'disabled:flex-col', '@5xl:flex-row', 'column'],
  ])('lets %s win over %s that is loaded after it', async (_one, _other, stronger, weaker, direction) => {
    for (const name of [stronger, weaker]) {
      const styles: string[] = [];
      // The rule alone, as in a box that is as wide as it asks for
      (await cssOf([name])).walkRules((rule) => void styles.push(rule.toString()));
      document.head.appendChild(document.createElement('style')).textContent = styles.join('\n');
    }
    const button = Object.assign(document.createElement('button'), { className: `${stronger} ${weaker}`, disabled: true });
    expect(getComputedStyle(document.body.appendChild(button)).flexDirection).toBe(direction);
  });

  // The widest that applies has to come last, whatever order the classes are written in
  it('lays out by the width of a box, the wider rule over the narrower', async () => {
    const root = await cssOf(['@container', '@4xl:p-4', '@lg:p-2', '@xl:p-3']);
    const widths: string[] = [];
    root.walkAtRules('container', (rule) => void widths.push(`${rule.params} ${String(rule.first)}`.replace(/\s+/g, ' ')));
    expect(root.toString()).toContain('container-type: inline-size');
    expect(widths.map((rule) => rule.match(/^\(min-width: (\w+)\).*padding: ([\d.]+rem)/)?.slice(1))).toEqual([
      ['32rem', '0.5rem'],
      ['36rem', '0.75rem'],
      ['56rem', '1rem'],
    ]);
  });
});
