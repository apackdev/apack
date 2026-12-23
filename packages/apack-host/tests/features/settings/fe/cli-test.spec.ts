// Whether a provider's command line tool can be used, which Settings asks the feature that plays the role `code`
import { afterEach, expect, it } from 'vitest';
import { state, type PortOutcome } from '@apackdev/state';
import { startFeTestRuntime } from '@apackdev/sdk/testing';
import { createNativeFrontendTestRegistry } from '@apackdev/host/fe/testing';
import { startSettings } from './settings-surface.ts';

const packs = createNativeFrontendTestRegistry();
let asked: Array<{ ask: string; args: unknown; left: boolean; answer(outcome: PortOutcome): Promise<void> }> = [];
startFeTestRuntime({
  packs,
  client: {
    ask(to, name, args, _heard, ended) {
      const ask = {
        ask: `${to} ${name}`,
        args,
        left: false,
        async answer(outcome: PortOutcome) {
          ended(outcome);
          await new Promise((resolve) => setTimeout(resolve, 0));
        },
      };
      asked.push(ask);
      return () => {
        ask.left = true;
      };
    },
  },
});

const addTools = () =>
  packs.registerFixture({ id: 'tools', features: { editor: { surface: { label: 'Editor', state: state()({}) }, designation: 'code' } } });
afterEach(() => {
  packs.unregisterPackFE('tools');
  asked = [];
});

it('shows where each tool is, or why it cannot be used, whichever is answered first', async () => {
  addTools();
  using settings = startSettings();
  settings.send({ type: 'CLI.TEST', provider: 'claude' });
  settings.send({ type: 'CLI.TEST', provider: 'codex' });
  expect(asked).toMatchObject([
    { ask: 'tools/editor TEST_CLI_PROVIDER', args: { provider: 'claude' } },
    { ask: 'tools/editor TEST_CLI_PROVIDER', args: { provider: 'codex' } },
  ]);
  expect(settings.data().cliTestResults).toEqual({ claude: { status: 'testing' }, codex: { status: 'testing' } });

  await asked[1]!.answer({ ok: false, failure: { kind: 'not-usable', message: 'codex is not signed in' } });
  await asked[0]!.answer({ ok: true, value: { resolvedPath: '/usr/local/bin/claude' } });
  expect(settings.data().cliTestResults).toEqual({
    claude: { status: 'success', resolvedPath: '/usr/local/bin/claude' },
    codex: { status: 'error', error: 'codex is not signed in' },
  });
});

it('shows what the last test of a tool found when it is tested again before the first has ended', async () => {
  addTools();
  using settings = startSettings();
  settings.send({ type: 'CLI.TEST', provider: 'claude' });
  settings.send({ type: 'CLI.TEST', provider: 'claude' });
  expect(asked.map(({ left }) => left)).toEqual([true, false]);
  await asked[1]!.answer({ ok: true, value: { resolvedPath: '/new/claude' } });
  await asked[0]!.answer({ ok: true, value: { resolvedPath: '/old/claude' } });
  expect(settings.data().cliTestResults).toEqual({ claude: { status: 'success', resolvedPath: '/new/claude' } });
});

it('says that nothing can test a tool when no pack plays the role', async () => {
  using settings = startSettings();
  settings.send({ type: 'CLI.TEST', provider: 'claude' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(settings.data().cliTestResults).toMatchObject({
    claude: { status: 'error', error: expect.stringContaining('No feature designated for "code"') },
  });
});
