// A person's details, each saved by itself as it is filled in, a number that is known for what it is as it is written
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';
import type { SettingsSnapshot } from '@apackdev/sdk/types';
import { byRole, fakePrompts, fakeSettings, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';

vi.mock('@/runtime/settings', () => ({ useWindowSettingsSnapshot: () => snapshot }));

import Personal from '@/views/settings/pages/Personal.vue';

const text = { type: 'string' };
const personal = {
  type: 'object',
  properties: { name: text, phoneNumber: text, address: { type: 'object', properties: { city: text, postalCode: text } } },
};
const snapshot = shallowRef({
  catalog: {
    revision: 0,
    app: { schema: { type: 'object', properties: { personal } }, defaults: { personal: {} } },
    packs: {},
    features: {},
  },
} as unknown as SettingsSnapshot);

let settings: ReturnType<typeof fakeSettings>;
let stopHost: () => void;
beforeEach(async () => {
  settings = fakeSettings({ app: { personal: {} } });
  stopHost = startFeTestRuntime({ settings, prompts: fakePrompts() });
  await mount(Personal, { title: 'Personal' });
});
afterEach(() => {
  unmountAll();
  stopHost();
});

/** Fills a field in and leaves it, which saves it, and answers what it shows then */
async function fill(name: string, value: string) {
  const field = byRole('textbox', name) as HTMLInputElement;
  field.focus();
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.blur();
  await settle();
  return field.value;
}

it('saves each detail by itself', async () => {
  await fill('Name', 'Ada');
  await fill('City', 'London');
  expect(settings.updates).toEqual([
    { target: { kind: 'app' }, path: ['personal', 'name'], value: 'Ada' },
    { target: { kind: 'app' }, path: ['personal', 'address', 'city'], value: 'London' },
  ]);
});

it.each([
  ['Phone number', '5551234567', '(555) 123-4567'],
  ['Phone number', '555.123.4567', '(555) 123-4567'],
  ['Phone number', '+44 20 7946 0958', '+44 20 7946 0958'],
  ['Phone number', '020 7946 0958', '020 7946 0958'],
  ['Postal code', '123456789', '12345-6789'],
  ['Postal code', '12345', '12345'],
  ['Postal code', 'SW1A 1AA', 'SW1A 1AA'],
])('%s: writes %s as %s', async (name, typed, written) => {
  expect(await fill(name, typed)).toBe(written);
  expect(settings.updates.at(-1)!.value).toBe(written);
});
