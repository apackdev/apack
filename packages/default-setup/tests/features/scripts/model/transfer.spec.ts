import { describe, expect, it } from 'vitest';
import { fileNameOf } from '#features/scripts/model/parse.ts';
import { scriptFile, scriptsIn, type ScriptFile } from '#features/scripts/model/transfer.ts';

const script: ScriptFile = {
  id: 'Script-1',
  kind: 'prompt',
  label: 'Summary',
  description: 'In three points',
  category: 'Writing',
  params: {
    type: 'object',
    properties: { text: { type: 'string', title: 'Text' }, points: { type: 'number', default: 3 } },
    required: ['text'],
  },
  output: { type: 'object', properties: { points: { type: 'array' } } },
  code: 'return `${params.points} points of:\n${params.text}`;',
};

describe('a script as a file', () => {
  it('comes back as it went, without what the app knows of it beside', () => {
    expect(scriptsIn(scriptFile(script))).toEqual([script]);
    expect(scriptsIn(scriptFile({ ...script, origin: 'own', rowId: 'Script-1' } as ScriptFile))).toEqual([script]);
  });

  it.each<[string, object, string]>([
    ['a flow', { triggers: [] }, 'This is a flow. Import it in Flows'],
    ['no id', { id: undefined }, 'id is missing'],
    ['the id of something else', { id: 'Thread-1' }, 'id should be "Script-…", or "<pack>/<name>" for one that comes with a pack'],
    ['half an id', { id: 'Script-' }, 'id should be "Script-…"'],
    ['another kind', { kind: 'step' }, 'kind should be one of action, prompt'],
    ['params that are a list', { params: [] }, 'params should be an object'],
    [
      'params without a schema',
      { params: { type: 'object', properties: { text: 'string' } } },
      'params.properties.text should be an object',
    ],
    ['no code', { code: undefined }, 'code is missing'],
  ])('is refused with %s, saying where', (_what, change, problem) => {
    expect(() => scriptsIn(JSON.stringify({ ...script, ...change }))).toThrow(problem);
  });

  it('is named after what it is called', () => {
    expect(fileNameOf('Greet a new thread!')).toBe('greet-a-new-thread');
    expect(fileNameOf('Übersicht / täglich')).toBe('übersicht-täglich');
    expect(fileNameOf('…')).toBe('untitled');
    expect(fileNameOf('../../etc')).toBe('etc');
  });
});
