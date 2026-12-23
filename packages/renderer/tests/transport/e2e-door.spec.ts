// What the E2E suite's driver does through a window: it sends a system an event, and asks one.
import { expect, it } from 'vitest';
import { refusedTell } from '@apackdev/host/transport/client-end';
import { e2eSystems } from '@/transport/e2e-door';
import { arrived, mainProcess } from './main-process.ts';

const main = mainProcess();
Object.assign(window, { electronAPI: main.bridge });

it('asks what the driver names with what else its event holds, and hands on how it ended', async () => {
  const backend = main.connect();
  const [answered, refused] = [
    e2eSystems.ask('default-setup/code', { type: 'explorer.READ_FILE', path: '/a' }),
    e2eSystems.ask('default-setup/code', { type: 'explorer.READ_FILE', path: '/b' }),
  ];
  await arrived();
  expect(backend.asked).toMatchObject([
    { to: 'default-setup/code', name: 'explorer.READ_FILE', args: { path: '/a' } },
    { to: 'default-setup/code', name: 'explorer.READ_FILE', args: { path: '/b' } },
  ]);
  const outcomes = [
    { ok: true, value: { content: 'hello' } },
    { ok: false, failure: { kind: 'missing', message: 'There is no such file' } },
  ] as const;
  backend.asked.forEach(({ answer }, index) => answer(outcomes[index]!));
  expect(await Promise.all([answered, refused])).toEqual(outcomes);
});

it('sends a system an event, resolving once it was handled, or says why no system takes it', async () => {
  const backend = main.connect();
  const [handled, refused] = [
    e2eSystems.send('default-setup/code', { type: 'SEND_STATE' }),
    e2eSystems.send('default-setup/nothing', { type: 'SEND_STATE' }),
  ];
  await arrived();
  expect(backend.heard).toEqual([
    'tell default-setup/code SEND_STATE',
    'ask host/bus handled',
    'tell default-setup/nothing SEND_STATE',
    'ask host/bus handled',
  ]);
  const passed = { ok: false, failure: { kind: 'unavailable', message: 'Nothing answers that' } } as const;
  // The first was handled before the backend came to the second, which it reports to this window as it answers in order
  backend.asked[0]!.answer(passed);
  await handled;
  const title = refusedTell('default-setup/nothing', 'SEND_STATE');
  backend.tell('host/application', { type: 'SYSTEM_ERROR', title, message: 'Unknown system: "default-setup/nothing"' });
  backend.asked[1]!.answer(passed);
  await expect(refused).rejects.toThrow('Unknown system: "default-setup/nothing"');
});
