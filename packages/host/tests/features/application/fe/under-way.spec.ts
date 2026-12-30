// What goes on in the app that ends with it, as a window puts it together from what each feature says.
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { followUnderWay, type UnderWay } from '../../../../src/fe/index.ts';
import { fakeShell } from './fakes.ts';

let shell: ReturnType<typeof fakeShell>;
/** What hears each feature that is followed, by its ref */
let following: Map<string, (update: ViewUpdate) => void>;
let told: UnderWay[];
let stop: () => void;

const says = (ref: string, ...lines: string[]) => following.get(ref)!({ ok: true, value: lines, commit: 0 });
const now = () => told.at(-1);

beforeEach(() => {
  [following, told] = [new Map(), []];
  shell = fakeShell({ surfaces: [] });
  shell.client.watchView.mockImplementation(({ ref, view }, hear) => {
    if (view !== 'underWay') return () => {};
    following.set(ref, hear);
    return () => following.delete(ref);
  });
  shell.offer(
    { ref: 'mine/flows', label: 'Flows', views: ['attention', 'underWay'] },
    { ref: 'mine/notes' },
    { ref: 'mine/agents', views: ['underWay'] },
  );
  stop = followUnderWay(shell.options, (underWay) => told.push(underWay));
});
afterEach(() => stop());

it('is what each feature says, a thing said twice once, and complete when all of them have said', () => {
  expect([...following.keys()]).toEqual(['mine/flows', 'mine/agents']);
  expect(now()).toEqual({ lines: [], isComplete: false });
  says('mine/agents', 'Codex in “Parser”');
  expect(now()).toEqual({ lines: ['Codex in “Parser”'], isComplete: false });
  says('mine/flows', 'The flow “Nightly”', 'The flow “Nightly”');
  expect(now()).toEqual({ lines: ['The flow “Nightly”', 'Codex in “Parser”'], isComplete: true });
  says('mine/agents');
  expect(now()).toEqual({ lines: ['The flow “Nightly”'], isComplete: true });
});

it('says which feature it could not ask', () => {
  says('mine/agents', 'Codex in “Parser”');
  following.get('mine/flows')!({ ok: false, error: 'No such table', commit: 0 });
  expect(now()).toEqual({ lines: ["Couldn't check Flows: No such table", 'Codex in “Parser”'], isComplete: true });
});

it('is of the packs that run, and waits for what one says that started', () => {
  says('mine/flows', 'The flow “Nightly”');
  says('mine/agents');
  shell.offer({ ref: 'mine/agents', views: ['underWay'] }, { ref: 'other/builds', views: ['underWay'] });
  expect(now()).toEqual({ lines: [], isComplete: false });
  says('other/builds', 'The build of “site”');
  expect(now()).toEqual({ lines: ['The build of “site”'], isComplete: true });

  // What it said before it stopped is not what it says now
  shell.offer({ ref: 'mine/agents', views: ['underWay'] });
  shell.offer({ ref: 'mine/agents', views: ['underWay'] }, { ref: 'other/builds', views: ['underWay'] });
  expect(now()).toEqual({ lines: [], isComplete: false });
});

it('is nothing where no feature has anything to say, and is followed no longer than it is asked for', () => {
  shell.offer({ ref: 'mine/notes' });
  expect(now()).toEqual({ lines: [], isComplete: true });
  shell.offer({ ref: 'mine/agents', views: ['underWay'] });
  stop();
  const before = told.length;
  shell.offer({ ref: 'mine/flows', views: ['underWay'] });
  expect([...following.keys(), told.length - before]).toEqual([0]);
});
