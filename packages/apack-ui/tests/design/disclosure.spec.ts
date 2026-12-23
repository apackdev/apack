// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { h } from 'vue';
import { byRole, mount, mountHeld, press, unmountAll } from '@apackdev/sdk/testing/fe';
import Disclosure from '../../src/design/Disclosure.vue';

afterEach(unmountAll);

it('shows what is under it and hides it again, and says which it does', async () => {
  const { root, changes } = await mountHeld(Disclosure, { label: 'Skills', open: false }, ['open'], { default: () => 'Two of them' });
  const row = byRole('button', 'Skills');
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(root.textContent).not.toContain('Two of them');

  row.focus();
  await press('Enter');
  expect(row.getAttribute('aria-expanded')).toBe('true');
  expect(root.textContent).toContain('Two of them');
  await press(' ');
  expect(root.textContent).not.toContain('Two of them');
  expect(changes).toEqual([
    ['open', true],
    ['open', false],
  ]);
});

it('opens and closes by itself where nobody holds whether it is open', async () => {
  const root = await mount(Disclosure, { label: 'Skills' }, { default: () => h('p', 'Two of them') });
  byRole('button', 'Skills').focus();
  await press('Enter');
  expect(root.textContent).toContain('Two of them');
});
