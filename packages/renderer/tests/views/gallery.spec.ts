import { expect, it, vi } from 'vitest';
import kit from '@apackdev/ui/package.json';
import { settle } from '@apackdev/sdk/testing/fe';
import '@/boot/gallery';

/** What the page complains of. It is drawn as it is loaded, so this and its place in the document come first */
const complaints = vi.hoisted(() => {
  const complaints: unknown[][] = [];
  for (const level of ['error', 'warn'] as const) {
    vi.spyOn(console, level).mockImplementation((...words: unknown[]) => void complaints.push(words));
  }
  document.body.innerHTML = '<div id="app"></div>';
  return complaints;
});

// It needs a browser that lays text out, and what its editors do is held by the kit's own specs
vi.mock('@apackdev/ui/monaco/load', () => ({ loadMonaco: () => new Promise(() => {}) }));

/** Still drawn with by a screen that is about to be replaced, and to go with it */
const LEAVING = [
  'Autocomplete',
  'CategoryFilter',
  'CollapsibleSection',
  'NameSaveHeader',
  'ParameterRow',
  'ScrollToBottomFob',
  'ToastNotification',
  'TrackedContextMenuRoot',
];

it('shows every control there is, and none of them complains', async () => {
  await settle();
  const shown = Array.from(document.querySelectorAll('h3'), (heading) => heading.textContent.split(',')[0]);
  const controls = Object.keys(kit.exports).flatMap((path) => /^\.\/design\/(\w+)$/.exec(path)?.[1] ?? []);
  expect(shown).toContain('Button');
  expect(controls.filter((name) => !shown.includes(name))).toEqual(LEAVING);
  expect(complaints).toEqual([]);
});
