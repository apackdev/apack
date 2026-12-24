// @vitest-environment jsdom
// Names a person can only take away: whoever holds them does it, and the keyboard goes on with the next
import { afterEach, expect, it, vi } from 'vitest';
import { byRole, mountHeld, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import NamesToRemove from '../../src/design/NamesToRemove.vue';

afterEach(unmountAll);

/** Presses a name's button as the mouse and the keyboard do, which goes to it first */
const remove = (name: string) => {
  const button = byRole('button', `Remove ${name}`);
  button.focus();
  button.click();
};

const draw = async (names: string[]) => {
  const onRemove = vi.fn();
  const { props } = await mountHeld(NamesToRemove, { label: 'Trusted', names, onRemove }, []);
  /** What their holder does once it was asked, which can take a while */
  const now = async (left: string[]) => {
    props.names = left;
    await settle();
  };
  return { onRemove, now };
};

it('asks for one to be taken away, and goes on with the next once it has gone', async () => {
  const { onRemove, now } = await draw(['/work/a', '/work/b', '/work/c']);

  remove('/work/b');
  await settle();
  expect(onRemove.mock.calls).toEqual([['/work/b']]);
  expect(document.activeElement, 'it is there until its holder took it away').toBe(byRole('button', 'Remove /work/b'));
  await now(['/work/a', '/work/c']);
  expect(document.activeElement).toBe(byRole('button', 'Remove /work/c'));

  remove('/work/c');
  await now(['/work/a']);
  expect(document.activeElement).toBe(byRole('button', 'Remove /work/a'));

  remove('/work/a');
  await now([]);
  expect(document.activeElement!.textContent).toBe('None');
});

it('leaves the keyboard where the person has gone on to meanwhile', async () => {
  const { now } = await draw(['/work/a', '/work/b']);
  const elsewhere = document.body.appendChild(document.createElement('button'));
  remove('/work/a');
  elsewhere.focus();
  await now(['/work/b']);
  expect(document.activeElement).toBe(elsewhere);
  elsewhere.remove();
});
