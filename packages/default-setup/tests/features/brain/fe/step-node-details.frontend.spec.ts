// The panel a run's step opens beside the canvas, from the keyboard: it takes the focus and gives it back
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import StepNodeDetails from '#features/brain/fe/components/StepNodeDetails.vue';
import { mount, unmountAll } from '../../../_support/page.ts';

beforeEach(() => {
  startFeTestRuntime();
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
  const props = reactive<{ node?: unknown }>({ node: undefined });
  await mount(StepNodeDetails, props);
  const { node, elsewhere } = page();
  props.node = { id: 'RunNode-1', label: 'Ask', status: 'active', nodeType: 'llm' };
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('BUTTON'));
  return { props, node, elsewhere };
}

it('gives the focus back to the node it was opened from', async () => {
  const { props, node } = await opened();
  props.node = undefined;
  await nextTick();
  expect(document.activeElement).toBe(node);
});

it('leaves the focus where the user took it when the step goes away by itself', async () => {
  const { props, elsewhere } = await opened();
  elsewhere.focus();
  props.node = undefined;
  await nextTick();
  expect(document.activeElement).toBe(elsewhere);
});
