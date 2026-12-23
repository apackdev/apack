import * as fs from 'node:fs';
import * as path from 'node:path';
import postcss, { type Root, type Rule } from 'postcss';
import tailwindcss from 'tailwindcss';
import { beforeAll, describe, expect, it } from 'vitest';
import { uiTailwindPreset } from '../src/tailwind-preset.ts';

/** `src/tokens.css` and the classes that read it: every text colour reads in both themes, and every name leads somewhere */
const SRC = path.join(import.meta.dirname, '..', 'src');

type Rgb = [number, number, number];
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

const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([red, green, blue]: Rgb) => 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);

/** WCAG 2's contrast ratio of two colours */
function contrast(one: Rgb, other: Rgb): number {
  const [light, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (darker + 0.05);
}

/** `color` at an opacity over an opaque ground, as a browser paints it */
const over = (color: Rgb, opacity: number, ground: Rgb): Rgb =>
  color.map((value, index) => value * opacity + ground[index] * (1 - opacity)) as Rgb;

const TONES = ['accent', 'success', 'warning', 'danger', 'info'];
const TAGS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => `tag-${number}`);
const AA = 4.5;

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

  it('keeps text readable on a row under the pointer, and all but the quietest on a selected one', () => {
    for (const name of ['fg', 'fg-muted', 'fg-subtle']) expect(contrast(tokens[name], tokens.hover), name).toBeGreaterThanOrEqual(AA);
    for (const name of ['fg', 'fg-muted']) expect(contrast(tokens[name], tokens.selected), name).toBeGreaterThanOrEqual(AA);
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
      'bg-neutral-800',
      'bg-neutral-850',
      'hover:bg-neutral-750',
    ]);
  });

  it('names no variable the stylesheet does not set', () => {
    const named = [...JSON.stringify(uiTailwindPreset).matchAll(/var\(--([\w-]+)\)/g)].map((match) => match[1]);
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((name) => !(name in dark))).toEqual([]);
  });

  it("has the grays some screens name beside Tailwind's own", () => {
    expect(Object.keys(declarations('.bg-neutral-800'))).toContain('background-color');
    expect(Object.keys(declarations('.bg-neutral-850'))).toContain('background-color');
    expect(Object.keys(declarations(String.raw`.hover\:bg-neutral-750:hover`))).toContain('background-color');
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
