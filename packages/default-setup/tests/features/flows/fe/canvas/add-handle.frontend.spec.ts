// The button on a node that adds the step after it, from the keyboard: the menu it opens gives the focus back to it
import { afterEach, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick } from 'vue';
import AddHandle from '#features/flows/fe/canvas/nodes/AddHandle.vue';
import { button, mount, unmountAll } from '../../../../_support/page.ts';

const menu = vi.hoisted(() => ({ close: () => {} }));

vi.mock('@vue-flow/core', async (original) => ({ ...(await original<object>()), Handle: { render: () => null } }));
vi.mock('#features/flows/fe/canvas/components/NodeTypeMenu.vue', () => ({
  default: defineComponent({
    props: { open: Boolean },
    emits: ['update:open', 'select'],
    setup(props, { emit }) {
      menu.close = () => emit('update:open', false);
      return () => (props.open ? h('div', { role: 'menu' }, h('button', 'Action')) : null);
    },
  }),
}));

afterEach(unmountAll);

async function opened() {
  await mount(AddHandle, { nodeId: 'Node-1' });
  button('Add next step').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  await nextTick();
  button('Action').focus();
}
const close = async () => {
  menu.close();
  await nextTick();
  await nextTick();
};

it('takes the focus back when its menu closes', async () => {
  await opened();
  await close();
  expect(document.activeElement).toBe(button('Add next step'));
});

it('leaves the focus where the user put it', async () => {
  await opened();
  const elsewhere = document.body.appendChild(document.createElement('input'));
  elsewhere.focus();
  await close();
  expect(document.activeElement).toBe(elsewhere);
});
