// @vitest-environment jsdom
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { editor } from 'monaco-editor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followAppTheme } from '../src/monaco/internal/theme.ts';
import { currentTheme, onThemeChange, tokenColor } from '../src/theme.ts';

/** The window's colours as values, and Monaco drawn in them */
const root = document.documentElement;

/** A theme change is told on a microtask, as a `MutationObserver` tells it */
async function setTheme(theme: string): Promise<void> {
  root.dataset.theme = theme;
  await Promise.resolve();
}

beforeEach(() => {
  const style = document.createElement('style');
  style.textContent = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'tokens.css'), 'utf-8');
  document.head.append(style);
});
afterEach(() => {
  document.head.replaceChildren();
  delete root.dataset.theme;
});

describe('a token as a value', () => {
  it('is the colour of the theme the window is in', async () => {
    expect(currentTheme()).toBe('dark');
    expect(tokenColor('surface')).toBe('#1b1b1b');
    await setTheme('light');
    expect(currentTheme()).toBe('light');
    expect(tokenColor('surface')).toBe('#ffffff');
  });

  it('takes an opacity', () => {
    expect(tokenColor('surface', 0.5)).toBe('#1b1b1b80');
    expect(tokenColor('surface', 0)).toBe('#1b1b1b00');
  });

  it('says which colour a window does not define, rather than drawing nothing', () => {
    document.head.replaceChildren();
    expect(() => tokenColor('accent')).toThrow('--accent');
  });
});

describe('a change of theme', () => {
  it('is told once for each change, until nobody listens', async () => {
    const heard: string[] = [];
    const stop = onThemeChange((theme) => heard.push(theme));
    await setTheme('dark');
    expect(heard, 'the theme it already had').toEqual([]);
    await setTheme('light');
    await setTheme('dark');
    expect(heard).toEqual(['light', 'dark']);
    stop();
    await setTheme('light');
    expect(heard).toHaveLength(2);
  });
});

describe("Monaco's theme", () => {
  const defined: (editor.IStandaloneThemeData & { name: string })[] = [];
  const setMonacoTheme = vi.fn();
  const monaco = {
    editor: {
      defineTheme: (name: string, theme: editor.IStandaloneThemeData) => defined.push({ ...theme, name }),
      setTheme: setMonacoTheme,
    },
  } as unknown as typeof import('monaco-editor');
  let stop: (() => void) | undefined;
  beforeEach(() => {
    defined.length = 0;
    stop = followAppTheme(monaco);
  });
  afterEach(() => stop?.());

  it("is the window's, and follows it", async () => {
    expect(setMonacoTheme).toHaveBeenLastCalledWith(defined.at(-1)!.name);
    expect(defined.at(-1)).toMatchObject({ base: 'vs-dark', colors: { 'editor.background': '#1b1b1b' } });
    await setTheme('light');
    expect(defined.at(-1)).toMatchObject({ base: 'vs', colors: { 'editor.background': '#ffffff' } });
    expect(defined).toHaveLength(2);
  });

  // Monaco throws for a rule that isn't six digits, and paints a colour it can't read in red
  it('is written in the forms Monaco reads', () => {
    const { rules, colors } = defined.at(-1)!;
    expect(rules.length).toBeGreaterThan(10);
    for (const { token, foreground } of rules) expect(foreground, token).toMatch(/^[0-9a-f]{6}$/);
    for (const [name, color] of Object.entries(colors)) expect(color, name).toMatch(/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/);
  });
});
