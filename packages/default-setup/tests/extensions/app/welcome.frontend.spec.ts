// @vitest-environment jsdom
// The letter a person is met with: it can be read, and left with whatever they press first, which is the tour
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  byRole,
  fakePrompts,
  mount,
  press,
  settle,
  startFeTestRuntime,
  stopFeTestRuntime,
  unmountAll,
  type FakePrompts,
} from '@apackdev/sdk/testing/fe';
import Welcome from '../../../src/extensions/app/Welcome.vue';

const { closeDevLetter, openLink } = vi.hoisted(() => ({ closeDevLetter: vi.fn(), openLink: vi.fn() }));
vi.mock('@apackdev/sdk/fe', async (original) => ({
  ...(await original<typeof import('@apackdev/sdk/fe')>()),
  useShell: () => ({ closeDevLetter }),
  openLink,
}));

const openTour = vi.fn<() => Promise<void>>();
let prompts: FakePrompts;
beforeEach(async () => {
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  vi.stubGlobal('electronAPI', { tour: { open: openTour } });
  await mount(Welcome);
  await settle();
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('shows the person around with Enter, and is gone once the tour is on the screen', async () => {
  const onScreen = Promise.withResolvers<void>();
  openTour.mockReturnValueOnce(onScreen.promise);
  await press('Enter');
  await press('Enter');
  expect(openTour, 'one at a time').toHaveBeenCalledOnce();
  expect(closeDevLetter).not.toHaveBeenCalled();

  onScreen.resolve();
  await settle();
  expect(closeDevLetter).toHaveBeenCalledOnce();
});

it('says that the tour could not be opened, and stays for the person to go on', async () => {
  openTour.mockRejectedValueOnce(new Error("The tour didn't start"));
  await press('Enter');
  await settle();
  expect(prompts.notices).toEqual([expect.objectContaining({ kind: 'error', title: "Couldn't open the tour" })]);
  expect(closeDevLetter).not.toHaveBeenCalled();

  openTour.mockResolvedValueOnce();
  byRole('button', 'Show me around').click();
  await settle();
  expect(closeDevLetter).toHaveBeenCalledOnce();
});

it.each([
  ['Escape', () => press('Escape')],
  ['its other button', () => byRole('button', 'Get started').click()],
])('is left without the tour with %s', async (_with, leave) => {
  await leave();
  expect(closeDevLetter).toHaveBeenCalledOnce();
  expect(openTour).not.toHaveBeenCalled();
});

it('opens where feedback goes, and stays open', () => {
  byRole('button', 'feedback').click();
  expect(openLink).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/discord\.gg\//));
  expect(closeDevLetter).not.toHaveBeenCalled();
  expect(byRole('dialog', 'A letter from the dev')).toBeDefined();
});
