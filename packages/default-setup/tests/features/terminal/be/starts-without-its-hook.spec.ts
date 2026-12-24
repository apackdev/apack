// A terminal whose shell integration cannot be written still opens — and that matters because the setting
// that arranges it is now **on by default**.
//
// Before F14 closed, this path was unreachable for everybody: the one line that ever wrote
// `enableShellIntegration` wrote `false`, so nothing wrote an rc file and nothing could fail to. Turning the
// capability on is what makes "the data dir is read-only, the disk is full, the write was refused" a thing
// a user can hit on an ordinary terminal open.
//
// The trade is stated in the code and asserted here: a shell that starts without its hook is a terminal that
// does not follow `cd`; a shell that does not start is not a terminal. So the write failing must cost the
// facts and nothing else.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { integrationDirectory } from '#features/terminal/be/shell-integration.ts';
import { recordingBroker } from './_support/recording-broker.ts';
import { answered } from '../../../_support/asks.ts';
import type { TerminalInfo } from '#features/terminal/be/types.ts';

const WINDOW = 'c-main';

const removeHooks = () => fs.rmSync(integrationDirectory(), { recursive: true, force: true });
afterEach(removeHooks);

describe('a shell whose integration could not be written', () => {
  it('still starts, carrying no arrangement', async () => {
    const broker = recordingBroker({ pidBase: 3000 });
    // Something else is where the hooks' folder goes, so none can be written
    removeHooks();
    fs.mkdirSync(path.dirname(integrationDirectory()), { recursive: true });
    fs.writeFileSync(integrationDirectory(), '');
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();

    const terminal = await answered<TerminalInfo>(app.ask('terminal', 'CREATE', {}, { client: WINDOW }));

    expect(terminal.id, 'the terminal broker.opened').toBeTruthy();
    expect(broker.opened, 'the shell was started').toHaveLength(1);
    // Not "the arrangement it would have had": a hook pointing at a file that was never written is worse
    // than none, since the shell would fail to start reading it
    expect(broker.opened[0]!.options.args, 'no launch arguments, because the file they name is not there').toBeUndefined();
    expect(Object.keys(broker.opened[0]!.options.env ?? {}), 'and nothing pointed at the directory').toEqual(['COLORFGBG']);
    expect(broker.opened[0]!.options.marksKey, 'a key was given for marks no hook is there to put it on').toBeUndefined();

    await app.stop();
    resetTestData();
  });

  it('starts with its arrangement when the write succeeds', async () => {
    // The refusal has to be about the failure and not about this path: the same open with a folder it can
    // write must carry the arrangement, or the case above would pass with the feature switched off
    const broker = recordingBroker({ pidBase: 3000 });
    removeHooks();
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();

    await answered<TerminalInfo>(app.ask('terminal', 'CREATE', {}, { client: WINDOW }));

    expect(fs.readdirSync(integrationDirectory()), 'the rc file was written').not.toHaveLength(0);
    const { args = [], env = {} } = broker.opened[0]!.options;
    const arranged = args.length > 0 || Object.keys(env).some((name) => name !== 'COLORFGBG');
    expect(arranged, 'and the shell was told how to read it').toBe(true);

    await app.stop();
    resetTestData();
  });

  it('leaves a hook alone that is as it should be, which the shell of another terminal may be reading', async () => {
    recordingBroker({ pidBase: 3000 });
    removeHooks();
    const app = await startApp({ systems: ['terminal'] });
    await app.connect();
    const hooks = () =>
      fs
        .readdirSync(integrationDirectory(), { recursive: true, encoding: 'utf8' })
        .map((name) => ({ name, file: fs.statSync(path.join(integrationDirectory(), name)).ino }));

    await answered<TerminalInfo>(app.ask('terminal', 'CREATE', {}, { client: WINDOW }));
    const written = hooks();
    await answered<TerminalInfo>(app.ask('terminal', 'CREATE', {}, { client: WINDOW }));
    expect(hooks()).toEqual(written);

    const changed = path.join(integrationDirectory(), written.find(({ name }) => path.extname(name) || name.startsWith('.'))!.name);
    const contents = fs.readFileSync(changed, 'utf8');
    fs.writeFileSync(changed, 'as an older apack wrote it');
    await answered<TerminalInfo>(app.ask('terminal', 'CREATE', {}, { client: WINDOW }));
    expect(fs.readFileSync(changed, 'utf8')).toBe(contents);
    expect(
      hooks().map(({ name }) => name),
      'something was left beside them',
    ).toEqual(written.map(({ name }) => name));

    await app.stop();
    resetTestData();
  });
});
