// What a pack's own code calls of the app, and what one run of a script is handed as `services`.
import * as os from 'node:os';
import { beforeEach, describe, expect, it } from 'vitest';
import { _packSettings, scriptServices, services, type OwnSecrets, type UserSecrets } from '../../src/services/index.ts';
import { addTestSecret, resetTestData, startTestRuntime, testPacks, testRootEvents } from '../../src/testing/index.ts';
import type { LogEvent } from '../../src/logger/index.ts';

process.env.APACK_ENV ??= 'test';
process.env.APACK_USER_DATA_DIR ??= os.tmpdir();

it('may be held before an app is there, and says how to bind one when it is used', () => {
  expect(() => services.onboarding).toThrow('No host is bound');
});

describe('with an app', () => {
  beforeEach(() => {
    startTestRuntime();
    resetTestData();
    testPacks.clear();
  });

  it('is the app as it is now', () => {
    expect(services.onboarding.isComplete()).toBe(false);
    services.onboarding.complete();
    expect(services.onboarding.isComplete()).toBe(true);
    addTestSecret('anthropic', 'Mine');
    expect(services.secrets.list().map(({ label }) => label)).toEqual(['Mine']);
  });

  it('keeps what a pack holds secret to that pack', () => {
    const [one, two] = ['one', 'two'].map((packId) => _packSettings(packId).ownSecrets);
    one.set('token', 'gho_one');
    expect(one.get('token')).toBe('gho_one');
    expect(two.get('token')).toBeUndefined();
    two.delete('token');
    expect(one.get('token')).toBe('gho_one');
    // The user's keys are for every pack, and lead to no pack's own
    expect(Object.keys(services.secrets).sort()).toEqual(['delete', 'list', 'rename', 'select', 'status']);
  });

  it('gives a script what the features offer beside what the app does', () => {
    const threads = { visit: () => 'visited' };
    testPacks.services.set('threads', threads);
    const script = scriptServices({ from: 'mini', via: 'script:greet' });
    expect(script.threads).toBe(threads);
    expect(script.terminal).toBe(services.terminal);
  });

  it('gives a script the secrets of the pack that runs it, and of no other', () => {
    const secretsOf = (from: string) =>
      (scriptServices({ from, via: 'script:greet' }) as { secrets: UserSecrets & { own: OwnSecrets } }).secrets;
    addTestSecret('anthropic', 'Mine');
    secretsOf('mini').own.set('token', 'gho_mini');
    expect(secretsOf('mini').own.get('token')).toBe('gho_mini');
    expect(_packSettings('mini').ownSecrets.get('token')).toBe('gho_mini');
    expect(secretsOf('other').own.get('token')).toBeUndefined();
    expect(
      secretsOf('mini')
        .list()
        .map(({ label }) => label),
    ).toEqual(['Mine']);
  });

  it('gives a script what a test puts in the place of one of them, its logger and its sends too', () => {
    const [terminal, logger, emitter] = [{ open: () => 'not the app' }, { info() {} }, { broadcast() {} }];
    testPacks.services.set('terminal', terminal).set('logger', logger).set('emitter', emitter);
    expect(scriptServices({ from: 'mini', via: 'script:greet' })).toMatchObject({ terminal, logger, emitter });
  });

  it('gives a script what a pack gathers as its `repository`, which is where scripts read its rows', () => {
    const repository = { threadQueries: { count: () => 3 } };
    testPacks.services.set('repository', repository);
    expect(scriptServices({ from: 'mini', via: 'script:greet' }).repository).toBe(repository);
  });

  it('signs what a script logs and sends with its name', () => {
    testPacks.surfaces.add('mini/notes');
    const logged: LogEvent[] = [];
    const sent: unknown[] = [];
    const stops = [testRootEvents.onLog((event) => logged.push(event)), testRootEvents.onSurfaceSend((message) => sent.push(message))];
    const { logger, emitter } = scriptServices({ from: 'mini', via: 'script:greet' }) as {
      logger: { info(message: string): void };
      emitter: { broadcast(surface: string, event: { type: string }): void };
    };
    logger.info('hello');
    emitter.broadcast('mini/notes', { type: 'GREETED' });
    for (const stop of stops) stop();
    expect(logged).toMatchObject([{ source: 'script:greet', message: 'hello' }]);
    expect(sent).toMatchObject([{ to: 'mini/notes', by: 'mini (script:greet)' }]);
  });
});
