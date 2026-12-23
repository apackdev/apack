// What the E2E suite's driver does through a window: it sends a system an event, and asks one.
import { expect, it } from 'vitest';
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

it('says why a send was refused', async () => {
  const backend = main.connect();
  const sent = e2eSystems.send('default-setup/nothing', { type: 'SEND_STATE' });
  await arrived();
  backend.asked[0]!.answer({ ok: false, failure: { kind: 'BAD_REQUEST', message: 'no system "default-setup/nothing"' } });
  await expect(sent).rejects.toThrow('no system "default-setup/nothing"');
});
