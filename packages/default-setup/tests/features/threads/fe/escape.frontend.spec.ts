// Escape pauses the agent only when nothing nearer had a use for it: a text it was pressed in, or whatever is open
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeChatInput, openChatInput } from '../../../_support/chat-input.ts';
import { button, press } from '../../../_support/page.ts';

let paused: number;

beforeEach(async () => {
  paused = 0;
  await openChatInput({
    isBusy: true,
    onPause: () => {
      paused += 1;
    },
  });
});

afterEach(closeChatInput);

it('pauses once from any control, however long the key is held', async () => {
  button('Pause').focus();
  await press('Escape');
  await press('Escape', { repeat: true });
  expect(paused).toBe(1);
});

it('leaves a text field to its own Escape, wherever in the window it is', async () => {
  const field = document.body.appendChild(document.createElement('input'));
  field.focus();
  await press('Escape');
  expect(paused).toBe(0);
});

it("pauses from the message on the second press, the first being the text's own", async () => {
  document.querySelector<HTMLElement>('.ProseMirror')!.focus();
  await press('Escape');
  expect(paused).toBe(0);
  await press('Escape');
  expect(paused).toBe(1);
});

it('closes an open menu on one press and pauses on the next', async () => {
  button('More actions').focus();
  await press('Enter');
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  await press('Escape');
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  expect(paused).toBe(0);
  button('More actions').focus();
  await press('Escape');
  expect(paused).toBe(1);
});

it('leaves alone a press that something else in the window used, whichever hears it first', async () => {
  const used = (event: KeyboardEvent) => event.preventDefault();
  window.addEventListener('keydown', used);
  button('Pause').focus();
  await press('Escape');
  window.removeEventListener('keydown', used);
  expect(paused).toBe(0);
});

it('leaves alone a press that something else in the window stopped, and the next key with it', async () => {
  const stopped = (event: KeyboardEvent) => event.stopImmediatePropagation();
  window.addEventListener('keydown', stopped);
  button('Pause').focus();
  await press('Escape');
  window.removeEventListener('keydown', stopped);
  await press('a');
  expect(paused).toBe(0);
});
