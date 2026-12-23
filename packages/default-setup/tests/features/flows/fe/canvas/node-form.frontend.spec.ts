// The form a flow's node opens over the canvas, from the keyboard: it takes the focus and gives it back
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import NodeForm from '#features/flows/fe/canvas/components/NodeForm.vue';
import { mount, unmountAll } from '../../../../_support/page.ts';

beforeEach(() => {
  startFeTestRuntime({
    catalog: {
      status: () => 'ready',
      problem: () => undefined,
      steps: () => [],
      references: () => [],
      frontend: () => [],
      artifacts: () => [],
      blocks: () => [],
      events: () => [],
      dsl: () => [],
      subscribe: () => () => {},
    },
  });
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

/** The node the panel is opened from, as the canvas draws one, and somewhere else the user may be typing */
function page() {
  const node = document.body.appendChild(document.createElement('div'));
  node.className = 'vue-flow__node';
  node.tabIndex = 0;
  // jsdom matches :focus-visible for nothing it was not told a key focused
  node.matches = () => true;
  const elsewhere = document.body.appendChild(document.createElement('input'));
  node.focus();
  return { node, elsewhere };
}

async function opened() {
  const props = reactive<{ selectedNode?: unknown }>({ selectedNode: undefined });
  await mount(NodeForm, props);
  const { node, elsewhere } = page();
  props.selectedNode = { id: 'Node-1', nodeType: 'keep_alive', label: 'Wait' };
  await vi.waitFor(() =>
    expect(document.querySelector('[data-onboarding-id="flow-node-form"]')?.contains(document.activeElement)).toBe(true),
  );
  return { props, node, elsewhere };
}

it('gives the focus back to the node it was opened from', async () => {
  const { props, node } = await opened();
  props.selectedNode = undefined;
  await nextTick();
  expect(document.activeElement).toBe(node);
});

it('leaves the focus where the user took it when the node goes away by itself', async () => {
  const { props, elsewhere } = await opened();
  elsewhere.focus();
  props.selectedNode = undefined;
  await nextTick();
  expect(document.activeElement).toBe(elsewhere);
});
