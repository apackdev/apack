// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import Section from '../../src/design/Section.vue';

afterEach(unmountAll);

it('is a part of the page that has the name of its title, and marks what was searched for', async () => {
  const root = await mount(Section, { title: 'Git', help: 'What the panel runs', query: 'panel' }, { default: () => 'Fetch' });
  const name = document.getElementById(root.querySelector('section')!.getAttribute('aria-labelledby')!);
  expect(name!.textContent).toBe('Git');
  expect(Array.from(root.querySelectorAll('mark'), ({ textContent }) => textContent)).toEqual(['panel']);
});

it('has no name of its own where it has no title', async () => {
  const root = await mount(Section, {}, { default: () => 'Fetch' });
  expect(root.querySelector('section')!.hasAttribute('aria-labelledby')).toBe(false);
  expect(root.textContent).toBe('Fetch');
});
