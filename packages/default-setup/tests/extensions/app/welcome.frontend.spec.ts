// @vitest-environment jsdom
// The letter a person is met with: it can be read, and left with whatever they press first
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import Welcome from '../../../src/extensions/app/Welcome.vue';

const { closeDevLetter, openLink } = vi.hoisted(() => ({ closeDevLetter: vi.fn(), openLink: vi.fn() }));
vi.mock('@apackdev/sdk/fe', async (original) => ({
  ...(await original<typeof import('@apackdev/sdk/fe')>()),
  useShell: () => ({ closeDevLetter }),
  openLink,
}));

beforeEach(async () => {
  await mount(Welcome);
  await settle();
});
afterEach(() => {
  unmountAll();
  vi.clearAllMocks();
});

it.each(['Enter', 'Escape'])('is left with %s', async (key) => {
  await press(key);
  expect(closeDevLetter).toHaveBeenCalledOnce();
});

it('opens where feedback goes, and stays open', () => {
  byRole('button', 'feedback').click();
  expect(openLink).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/discord\.gg\//));
  expect(closeDevLetter).not.toHaveBeenCalled();
  expect(byRole('dialog', 'A letter from the dev')).toBeDefined();
});
