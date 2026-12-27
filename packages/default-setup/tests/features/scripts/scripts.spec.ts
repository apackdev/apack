// What a user does with scripts, asked as the app's windows and other features ask it.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { defineAction, definePack, paramsSchema, text } from '@apackdev/sdk/define';
import { describePack } from '@apackdev/sdk/framework';
import { mockInference, registerPack, startApp, unregisterPack } from '@apackdev/tools/testing/harness';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ask } from '#generated/events.ts';
import type { ScriptItem } from '#features/scripts/model/items.ts';
import { scriptFile } from '#features/scripts/model/transfer.ts';
import * as services from '#features/scripts/services.ts';
import { all, byId } from '#features/scripts/views.ts';
import { answered } from '../../_support/asks.ts';

const pack = definePack({
  id: 'my-pack',
  name: 'My pack',
  features: {},
  scripts: [
    defineAction({
      id: 'say',
      label: 'Say it',
      category: 'Reach me',
      params: { words: text() },
      run: ({ params }) => `Said ${params.words}`,
    }),
  ],
});
/** What the app has of the script, its code as text */
const say = describePack(pack, { version: '1.0.0' }).scripts![0]!;
const SAY = 'my-pack/say';

/** All but what a pack ships as it is */
const mine = () => all().filter(({ id, origin }) => id !== SAY && origin !== 'shipped');
const at = (id: string): ScriptItem => byId({ id })!;

beforeEach(async () => {
  registerPack(pack);
  await startApp({ systems: [] });
});
afterEach(() => unregisterPack('my-pack'));

describe('a script of the user’s', () => {
  it('is written, changed, copied and deleted', async () => {
    const id = await answered(ask('scripts', 'add', { kind: 'action', label: 'Mine' }));
    expect(at(id)).toMatchObject({ origin: 'own', kind: 'action', label: 'Mine', category: 'General', code: '' });

    await answered(ask('scripts', 'change', { id, changes: { code: 'return 1;', description: 'One' } }));
    const copy = await answered(ask('scripts', 'duplicate', { id }));
    expect(at(copy)).toMatchObject({ label: 'Mine (copy)', code: 'return 1;', description: 'One' });
    await answered(ask('scripts', 'change', { id: copy, changes: { description: null } }));
    expect(at(copy)).not.toHaveProperty('description');
    expect(at(id)).toHaveProperty('description', 'One');

    await answered(ask('scripts', 'remove', { ids: [id] }));
    expect(mine().map((script) => script.id)).toEqual([copy]);
    expect(await ask('scripts', 'change', { id, changes: { code: '' } })).toMatchObject({ failure: { kind: 'not-found' } });
  });
});

describe('a shipped script', () => {
  it('is the user’s from the first change, under the id it had, until they reset it', async () => {
    await answered(ask('scripts', 'change', { id: SAY, changes: { code: "return 'Mine';" } }));
    expect(at(SAY)).toMatchObject({
      origin: 'edited',
      label: 'Say it',
      code: "return 'Mine';",
      startedFrom: say.code,
      shipped: { code: say.code },
    });
    // The second change is of the same row
    await answered(ask('scripts', 'change', { id: SAY, changes: { label: 'Tell' } }));
    expect(at(SAY)).toMatchObject({ label: 'Tell', code: "return 'Mine';", startedFrom: say.code });
    expect(byId({ id: at(SAY).rowId! })).toEqual(at(SAY));

    await answered(ask('scripts', 'remove', { ids: [SAY] }));
    expect(at(SAY)).toMatchObject({ origin: 'shipped', label: 'Say it', code: say.code });
    // There is nothing of the user's left to delete
    await answered(ask('scripts', 'remove', { ids: [SAY] }));
    expect(at(SAY)).toMatchObject({ origin: 'shipped' });
  });

  it('stays in its pack’s category when the user renames theirs', async () => {
    const id = await answered(ask('scripts', 'add', { kind: 'prompt', label: 'Mine', category: 'Reach me' }));
    await answered(ask('scripts', 'renameCategory', { from: 'Reach me', to: 'Tell me' }));
    expect(at(id).category).toBe('Tell me');
    expect(at(SAY).category).toBe('Reach me');
  });
});

describe('running one', () => {
  const script = { kind: 'action' as const, label: 'Try', category: 'General', params: paramsSchema({ n: text() }) };

  it('runs what is on the screen, whether or not it is saved, and says how it goes', async () => {
    const heard: string[] = [];
    const code = "progress('Half way');\nreturn { twice: params.n + params.n };";
    const outcome = await ask('scripts', 'run', { script: { ...script, code }, params: { n: 2 } }, { heard: (text) => heard.push(text) });
    expect(outcome).toEqual({ ok: true, value: { twice: '22' } });
    expect(heard).toEqual(['Half way']);
    expect(mine()).toEqual([]);
  });

  it('answers what went wrong and where, which is nothing for the app to report', async () => {
    const code = '\nreturn params.n.a.b;';
    expect(await ask('scripts', 'run', { script: { ...script, code }, params: { n: 'x' } })).toEqual({
      ok: false,
      failure: { kind: 'threw', message: expect.stringMatching(/reading 'b'\) \(line 2\)$/) },
    });
  });

  it('can have a model use tools of its own and answer in parts, both described as data', async () => {
    const { calls } = mockInference((call) =>
      call.messages.some(({ role }) => role === 'tool')
        ? JSON.stringify({ kind: 'bug' })
        : { toolCalls: [{ toolName: 'search', input: { words: 'crash' } }] },
    );
    const code = `
      const searched = [];
      const { output } = await services.inference.generateText({
        model: 'openai:gpt-5',
        prompt: params.n,
        tools: {
          search: {
            description: 'Search the issues',
            inputSchema: { type: 'object', properties: { words: { type: 'string' } } },
            execute: ({ words }) => (searched.push(words), ['#12 It crashes']),
          },
        },
        stopWhen: ({ steps }) => steps.length >= 3,
        output: { type: 'object', schema: { type: 'object', properties: { kind: { type: 'string' } } } },
      });
      return { ...output, searched };`;
    const answer = await answered(ask('scripts', 'run', { script: { ...script, code }, params: { n: 'Is this known?' } }));
    expect(answer).toEqual({ kind: 'bug', searched: ['crash'] });
    expect(calls).toHaveLength(2);
  });
});

describe('importing files', () => {
  const file = (name: string, ...scripts: object[]) => ({ name, text: JSON.stringify(scripts.length === 1 ? scripts[0] : scripts) });
  const greet = {
    id: 'Script-greet',
    kind: 'prompt',
    label: 'Greet',
    category: 'Hello',
    params: { type: 'object', properties: {} },
    code: '',
  };

  it('puts each back where it came from, however often', async () => {
    const files = [file('a.json', greet), file('b.json', { ...say, id: SAY, code: "return 'Theirs';" })];
    expect(await ask('scripts', 'importFiles', { files })).toMatchObject({ failure: { kind: 'would-replace', labels: ['Say it'] } });
    expect(mine()).toEqual([]);

    expect(await answered(ask('scripts', 'importFiles', { files, replace: true }))).toEqual(['Script-greet', SAY]);
    expect(at('Script-greet')).toMatchObject({ origin: 'own', label: 'Greet' });
    expect(at(SAY)).toMatchObject({ origin: 'edited', code: "return 'Theirs';", startedFrom: say.code });

    // They are there as the files have them, so there is nothing to ask
    await answered(ask('scripts', 'importFiles', { files }));
    expect(mine()).toHaveLength(1);
  });

  it('changes one that is there only once the user agrees, to just what the file holds', async () => {
    await answered(ask('scripts', 'importFiles', { files: [file('a.json', { ...greet, description: 'Says hello' })] }));
    const files = [file('a.json', { ...greet, label: 'Welcome' })];
    expect(await ask('scripts', 'importFiles', { files })).toMatchObject({ failure: { kind: 'would-replace', labels: ['Greet'] } });
    await answered(ask('scripts', 'importFiles', { files, replace: true }));
    expect(at('Script-greet').label).toBe('Welcome');
    expect(at('Script-greet')).not.toHaveProperty('description');
  });

  it('takes in nothing when one of them can’t be read, and says which and why', async () => {
    const files = [file('a.json', greet), file('b.json', { ...greet, id: 'Script-2', label: '' })];
    expect(await ask('scripts', 'importFiles', { files })).toMatchObject({
      failure: { kind: 'unreadable', message: 'b.json: label is empty' },
    });
    expect(await ask('scripts', 'importFiles', { files: [{ name: 'c.json', text: '{' }] })).toMatchObject({
      failure: { message: 'c.json: Not valid JSON' },
    });
    expect(mine()).toEqual([]);
  });
});

describe('exporting', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'scripts-'));
  afterAll(() => rmSync(folder, { recursive: true }));
  const written = () => readdirSync(folder).map((name) => readFileSync(path.join(folder, name), 'utf8'));

  it('writes each as a file of its own, over what was exported from it before and nothing else', async () => {
    writeFileSync(path.join(folder, 'say-it.json'), 'notes of my own');
    const id = await answered(ask('scripts', 'add', { kind: 'action', label: 'Say it' }));
    await answered(ask('scripts', 'exportTo', { ids: [id, SAY], folder }));
    expect(readdirSync(folder).toSorted()).toEqual(['say-it-2.json', 'say-it-3.json', 'say-it.json']);

    await answered(ask('scripts', 'change', { id, changes: { code: 'return 2;' } }));
    await answered(ask('scripts', 'exportTo', { ids: [id], folder }));
    expect(written().toSorted()).toEqual(['notes of my own', scriptFile(at(id)), scriptFile(at(SAY))].toSorted());
  });

  it('says why where it can’t', async () => {
    expect(await ask('scripts', 'exportTo', { ids: [SAY], folder: path.join(folder, 'gone') })).toMatchObject({
      ok: false,
      failure: { kind: 'unwritable', message: expect.stringContaining('no such file or directory') },
    });
  });
});

describe('what scripts call', () => {
  it('runs another by its id or its name, as the user has it now', async () => {
    expect(await services.scripts.run(SAY, { words: 'hi' })).toBe('Said hi');
    await answered(ask('scripts', 'change', { id: SAY, changes: { code: "return 'Mine ' + params.words;" } }));
    expect(await services.scripts.run('Say it', { words: 'hi' })).toBe('Mine hi');
    await expect(services.scripts.run('Say it')).rejects.toThrow('"Words" is required');
    await expect(services.scripts.run('Sing')).rejects.toThrow('There is no script named "Sing"');
    await answered(ask('scripts', 'duplicate', { id: SAY }));
    await answered(ask('scripts', 'change', { id: mine()[0]!.id, changes: { label: 'Say it' } }));
    await expect(services.scripts.run('Say it', { words: 'hi' })).rejects.toThrow('Several scripts are named "Say it"');
  });

  const fields = { kind: 'action', label: 'By a script', category: 'General', params: say.params, code: '' };

  it('reads and writes the app’s data, each write kept or, in one unit, all or none', () => {
    const { data } = services;
    const id = data.create('Script', fields);
    data.update(id, { label: 'Renamed' });
    expect(data.query.of('Script').where('label', 'Renamed').all()).toMatchObject([{ id }]);
    expect(() =>
      data.transact(() => {
        data.remove(id);
        throw new Error('Changed my mind');
      }),
    ).toThrow('Changed my mind');
    expect(() =>
      data.transact(() => {
        data.update(id, { label: 'Half done' });
        throw new Error('Not this either');
      }),
    ).toThrow('Not this either');
    expect(mine()).toMatchObject([{ label: 'Renamed' }]);
    data.transact(() => data.update(id, { label: 'Done' }));
    expect(mine()).toMatchObject([{ label: 'Done' }]);
    data.remove(id);
    expect(mine()).toEqual([]);
  });

  it('links rows, takes links away, and puts a row in the trash and out of it', () => {
    const { data } = services;
    const [one, other] = ['One', 'Other'].map((label) => data.create('Script', { ...fields, label })) as [string, string];
    const linked = () =>
      data.query
        .of('Script')
        .hasLink({ relKinds: ['duplicates'] })
        .ids();
    data.link(one, 'duplicates', other, { info: { why: 'both do nothing' } });
    expect(data.query.of('Script').outEdges('duplicates')).toMatchObject([
      { sourceId: one, targetId: other, info: { why: 'both do nothing' } },
    ]);
    data.unlink(one, 'duplicates', other);
    expect(linked()).toEqual([]);
    data.link(one, 'duplicates', other);
    data.link(other, 'duplicates', one);
    data.unlinkAll(one, 'duplicates');
    expect(linked()).toEqual([other]);

    data.trash(one);
    expect(data.query.of('Script').ids()).toEqual([other]);
    // What is in the trash counts for no link, and has its links again once it is back
    expect(linked()).toEqual([]);
    data.restore(one);
    expect(linked()).toEqual([other]);
  });
});
