// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { h } from 'vue';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import Banner from '../../src/design/Banner.vue';

afterEach(unmountAll);

it('is told at once by a screen reader when something went wrong, and else as the page that has it says', async () => {
  const roleOf = async (props: { tone: 'info' | 'warning' | 'danger'; role?: string }) =>
    (await mount(Banner, props, { default: () => 'Read this' })).querySelector('div')!.getAttribute('role');
  expect(await roleOf({ tone: 'danger' })).toBe('alert');
  expect(await roleOf({ tone: 'info' })).toBeNull();
  expect(await roleOf({ tone: 'warning', role: 'status' })).toBe('status');
});

it('has what can be done after the words', async () => {
  const root = await mount(Banner, { tone: 'info' }, { default: () => 'There is a newer version', actions: () => h('button', 'Compare') });
  expect(root.textContent).toBe('There is a newer versionCompare');
});
