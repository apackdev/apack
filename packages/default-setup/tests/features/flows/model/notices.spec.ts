import { describe, expect, it } from 'vitest';
import { attentionItem, withNotice, withoutSeen, type Notice } from '#features/flows/model/notices.ts';

const said = (title: string, run?: string) => ({ title, text: '', ...(run !== undefined && { run }) });
const failed = (error: string, run: string, trigger = 'start') => ({
  ...said('Tidy up', run),
  text: error,
  failed: { flow: 'Flow-1', trigger },
});
const after = (...all: Parameters<typeof withNotice>[1][]): readonly Notice[] => all.reduce<readonly Notice[]>(withNotice, []);

describe('what the person is told', () => {
  it('is each time another thing, with the text in one line and no longer than a list shows', () => {
    const [one, other] = after({ ...said('Done'), text: ' Three  threads\n\n- one\n' }, { ...said('Done'), text: 'word '.repeat(200) });
    expect(one!.id).not.toBe(other!.id);
    expect(one!.text).toBe('Three threads - one');
    expect(other!.text).toHaveLength(301);
    expect(other!.text.endsWith('…')).toBe(true);
  });

  it('of a flow that goes on failing is one thing, with what went wrong last', () => {
    const first = after(failed('No network', 'run-1'), said('Something else'));
    const again = withNotice(first, failed('No key', 'run-2'));
    expect(again).toMatchObject([{ id: first[0]!.id, since: first[0]!.since, text: 'No key', run: 'run-2' }, { title: 'Something else' }]);
  });

  it('is apart for each thing that starts a flow', () => {
    expect(after(failed('No network', 'run-1'), failed('No key', 'run-2', 'other'))).toHaveLength(2);
  });

  it('lets go of the oldest when there is no end to it', () => {
    const many = after(...Array.from({ length: 60 }, (_, index) => said(`Thing ${index}`)));
    expect([many.length, many[0]!.title, many.at(-1)!.title]).toEqual([50, 'Thing 10', 'Thing 59']);
  });
});

it('all that came from a run is seen with it, and what came from none with the list of runs', () => {
  const notices = after(said('A', 'run-1'), said('B', 'run-1'), said('C', 'run-2'), said('D'));
  const titles = (run?: string) => withoutSeen(notices, run).map(({ title }) => title);
  expect([titles('run-1'), titles()]).toEqual([
    ['C', 'D'],
    ['A', 'B', 'C'],
  ]);
});

it('a notice opens the run it came from, or else the list of them', () => {
  const [run, none] = after(failed('No key', 'run-1'), said('Hello')).map(attentionItem);
  expect(run).toMatchObject({ reason: 'error', title: 'Tidy up', detail: 'No key', open: { name: 'Run', params: { id: 'run-1' } } });
  expect(none).toMatchObject({ reason: 'notice', title: 'Hello', open: { name: 'runs' } });
  expect(none).not.toHaveProperty('detail');
});
