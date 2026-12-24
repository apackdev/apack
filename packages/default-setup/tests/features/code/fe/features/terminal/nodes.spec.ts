// The rows of the list of terminals, by which it knows what to draw again.
import { expect, it } from 'vitest';
import { nodesOf, type TerminalPlaces } from '#features/code/fe/features/terminal/nodes.ts';
import type { TerminalInfo } from '#features/code/fe/features/terminal/state.ts';
import { aTerminal } from '../../_support/code-surface.ts';

const API = 'Terminal-api';
const DOCS = 'Terminal-docs';
const TIDELINE = 'Terminal-tideline';

it('say what each is called, what runs it, and which of them are to be seen elsewhere', () => {
  const terminals = [
    aTerminal(TIDELINE, { title: 'tideline', shell: '/bin/zsh' }),
    aTerminal(API, { title: 'tideline', customTitle: 'api', target: { id: 'devbox', label: 'staging' } }),
  ];
  expect(nodesOf(terminals, { inPanel: TIDELINE, inTabs: [API] })).toMatchObject([
    { id: TIDELINE, name: 'tideline', isCurrent: true, isFaint: false, data: { runs: 'zsh', isInTab: false } },
    { id: API, name: 'api', isCurrent: false, isFaint: true, data: { runs: 'runs on staging', target: 'staging', isInTab: true } },
  ]);
});

it('are the ones they were, for as long as they say the same', () => {
  const terminals: TerminalInfo[] = [TIDELINE, DOCS, API].map((id) => aTerminal(id, { title: id.replace('Terminal-', '') }));
  const places: TerminalPlaces = { inPanel: TIDELINE, inTabs: [] };
  const before = nodesOf(terminals, places);
  const drawnAgain = (all: readonly TerminalInfo[], now: Partial<TerminalPlaces> = {}) =>
    nodesOf(all, { ...places, ...now }, before).flatMap((node) => (before.includes(node) ? [] : node.name));
  const docsWith = (change: Partial<TerminalInfo>) => terminals.map((one) => (one.id === DOCS ? { ...one, ...change } : one));

  expect(drawnAgain(terminals)).toEqual([]);
  expect(drawnAgain(docsWith({ kept: true, exited: { code: 0 } })), 'its marks see to that by themselves').toEqual([]);
  expect(drawnAgain(docsWith({ title: 'guides' }))).toEqual(['guides']);
  expect(drawnAgain(terminals, { inPanel: API }), 'the one that was shown, and the one that is').toEqual(['tideline', 'api']);
  expect(drawnAgain(terminals, { inTabs: [DOCS] })).toEqual(['docs']);
  expect(drawnAgain(terminals.slice(1)), 'the others, where one is closed').toEqual([]);
});
