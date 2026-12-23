// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import Badge from '../../src/design/Badge.vue';

afterEach(unmountAll);

it('is taken away by a cross that says what it does, and has none where it stays', async () => {
  const removed = vi.fn();
  await mount(Badge, { removeLabel: 'Search everything, not only work', onRemove: removed }, { default: () => 'work' });
  byRole('button', 'Search everything, not only work').focus();
  await press('Enter');
  expect(removed).toHaveBeenCalledOnce();
  unmountAll();

  await mount(Badge, {}, { default: () => 'work' });
  expect(document.querySelector('button')).toBeNull();
});
