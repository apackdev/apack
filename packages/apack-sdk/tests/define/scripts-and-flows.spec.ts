// What a pack writes to ship scripts and flows: as data it comes out as it was written, and the compiler knows what a
// script is given and which steps there are.
import { describe, expect, expectTypeOf, it } from 'vitest';
import { bool, choice, defineAction, defineFlow, definePrompt, number, optional, text } from '../../src/define/index.ts';
import type { ScriptServices } from '../../src/define/index.ts';

describe('a script a pack ships', () => {
  it('is given what its params say, and the same four things beside them', () => {
    const move = defineAction({
      id: 'move',
      label: 'Move',
      params: { to: text(), steps: number({ default: 1 }), how: choice({ options: ['fast', 'slow'] }), quietly: optional(bool()) },
      output: { moved: bool() },
      run({ params, services, signal, progress, log }) {
        expectTypeOf(params).toEqualTypeOf<{ to: string; steps: number; how: 'fast' | 'slow'; quietly?: boolean }>();
        expectTypeOf(services).toEqualTypeOf<ScriptServices>();
        expectTypeOf(signal).toEqualTypeOf<AbortSignal>();
        progress('Moving');
        log.info('Moved');
        return { moved: true };
      },
    });
    expect(move).toMatchObject({ kind: 'action', id: 'move', label: 'Move' });
    expect(Object.keys(move.params)).toEqual(['to', 'steps', 'how', 'quietly']);
  });

  it('may take nothing', () => {
    const now = defineAction({
      id: 'now',
      label: 'The time',
      run({ params }) {
        expectTypeOf(params).toEqualTypeOf<{}>();
        return Date.now();
      },
    });
    expect(now.params).toEqual({});
  });

  it('is a prompt when it answers what a model is asked', () => {
    const summary = definePrompt({
      id: 'summary',
      label: 'Summary',
      params: { text: text() },
      run: ({ params }) => [
        { role: 'system', content: 'Be brief' },
        { role: 'user', content: params.text },
      ],
    });
    expect(summary.kind).toBe('prompt');
    // @ts-expect-error a prompt answers text or messages
    definePrompt({ id: 'count', label: 'Count', run: () => 12 });
  });
});

describe('a flow a pack ships', () => {
  it('is made of the steps there are', () => {
    const flow = defineFlow({
      id: 'tell-me',
      label: 'Tell me',
      triggers: [
        {
          id: 'failed',
          on: { event: 'agent.turn.ended' },
          overlap: 'skip',
          steps: [
            {
              id: 'bad',
              type: 'branch',
              branches: [{ when: { all: [{ path: '$.event.outcome', op: 'equals', value: 'failed' }] }, steps: [] }],
              else: [{ id: 'wait', type: 'my-pack/wait', params: { seconds: 1 }, onError: 'continue' }],
            },
          ],
        },
      ],
    });
    expect(JSON.parse(JSON.stringify(flow))).toEqual(flow);
    // @ts-expect-error a step of the app's own is one of four
    defineFlow({ id: 'x', label: 'X', triggers: [{ id: 't', on: { event: 'e' }, steps: [{ id: 's', type: 'transform' }] }] });
    // @ts-expect-error nothing starts it
    defineFlow({ id: 'x', label: 'X', triggers: [{ id: 't', on: {}, steps: [] }] });
  });
});
