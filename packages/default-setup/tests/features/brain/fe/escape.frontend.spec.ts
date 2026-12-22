// Escape closes the details of a node, once for each press, and is left for the chat when none are open
import { afterEach, expect, it, vi } from 'vitest';
import { system } from '@apackdev/state';
import { waitFor } from '@apackdev/state/testing';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import BrainCanvas from '#features/brain/fe/canvas.vue';
import brainState from '#features/brain/fe/state.ts';
import { provide } from '#generated/state-fe.ts';
import { mount, press, unmountAll } from '../../../_support/page.ts';

const nothing = vi.hoisted(() => () => ({ default: { render: () => null } }));
vi.mock('#features/brain/fe/components/RunNodeGraph.vue', nothing);
vi.mock('#features/brain/fe/components/StepNodeDetails.vue', nothing);

const sys = system({ side: 'window' });
afterEach(() => {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
});

it('uses Escape while a node has its details open, and only then', async () => {
  startFeTestRuntime();
  const tree = {
    data: { flowRunNodeId: 'RunNode-0', runNodeTree: [], possibleEvents: [], flowHierarchy: [] },
    state: { type: 'BRAIN_STATE', paused: false, inspectEnabled: false },
  };
  sys.attach({
    tell: () => {},
    ask: (_to, name, _args, _progress, done) => {
      if (name === 'REQUEST_SURFACE_DATA') done({ ok: true, value: tree });
      return () => {};
    },
    follow: () => ({ stop: () => {} }),
  });
  const brain = sys.start('default-setup/brain', brainState);
  sys.send(brain, { type: 'SURFACE_STARTED', ownsAppLayout: true });
  await waitFor(sys, brain, (read) => read.at === 'ready.shown');
  await mount(BrainCanvas, {}, (app) => provide(app, sys));
  sys.send(brain, { type: 'NODE.CLICK', nodeId: 'RunNode-1' });
  expect(sys.read(brain).data.selectedStepNode?.id).toBe('RunNode-1');

  expect(await press('Escape')).toBe(true);
  expect(sys.read(brain).data.selectedStepNode).toBeUndefined();
  expect(await press('Escape')).toBe(false);
});
