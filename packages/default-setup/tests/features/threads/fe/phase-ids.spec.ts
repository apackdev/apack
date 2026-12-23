// The chat sends a phase by its id, which the agents' actions match on: its name is the user's to change in Settings
import { expect, it } from 'vitest';
import { system, type EventsOf } from '@apackdev/state';
import { defectGuard } from '@apackdev/state/testing';
import { settingsOf } from '#generated/settings.ts';
import threadsState from '#features/threads/fe/state.ts';
import type { threadsActiveChatState } from '#features/threads/fe/state/active-chat.ts';
import type { ThreadsSettings } from '../../../../src/features/threads/be/types.ts';

/** What a user has who set nothing */
const defaults = settingsOf('threads').get();

function startChat(settings: unknown) {
  const sent: { name: string; args: any }[] = [];
  const guard = defectGuard();
  const sys = system({ side: 'window', onDefect: guard.onDefect });
  sys.attach({
    tell: () => {},
    ask: (_to, name, args) => {
      sent.push({ name, args });
      return () => {};
    },
    follow: (_feature, _view, _args, _updated, failed) => {
      failed({ kind: 'unavailable', message: 'not used' });
      return { stop: () => {} };
    },
  });
  const activeChat = sys.child(sys.start('default-setup/threads', threadsState), 'activeChat');
  const send = (event: EventsOf<typeof threadsActiveChatState>) => sys.send(activeChat, event);
  send({ type: 'SETTINGS_UPDATED', settings: settings as ThreadsSettings, initial: true });
  return {
    send,
    /** The phase the next message is sent with */
    phaseSent: () => {
      send({ type: 'SEND_MESSAGE', text: 'hello' });
      return sent.filter((ask) => ask.name === 'USER_MSG').at(-1)!.args.phase as string;
    },
    [Symbol.dispose]: () => {
      guard.assertNone();
      sys.stop();
      guard[Symbol.dispose]();
    },
  };
}

it('starts in the default phase, sent by its id', () => {
  using chat = startChat(defaults);
  expect(chat.phaseSent()).toBe('plan');
});

it("sends another agent's first phase by its id once that agent is picked", () => {
  using chat = startChat(defaults);
  chat.send({ type: 'SET_MODE', mode: 'Codex' });
  expect(chat.phaseSent()).toBe('plan');
});

it('sends the same phase whatever the user has called it', () => {
  const renamed = structuredClone(defaults);
  for (const mode of renamed.chat.modes) for (const phase of mode.phases ?? []) phase.name = `My ${phase.name}`;
  using chat = startChat(renamed);
  expect(chat.phaseSent()).toBe('plan');
});

it('keeps the default phase the user chose', () => {
  using chat = startChat({ ...defaults, chat: { ...defaults.chat, defaultPhase: 'edit' } });
  expect(chat.phaseSent()).toBe('edit');
});
