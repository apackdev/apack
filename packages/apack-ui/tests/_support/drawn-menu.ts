import { defineComponent, h, shallowRef, type PropType } from 'vue';
import { usePopupKeys } from '../../src/composables/usePopupKeys.ts';

/** A menu drawn by hand, of what each of its rows does by its name, with the keys `usePopupKeys` gives it */
export const DrawnMenu = defineComponent({
  props: { show: Boolean, rows: { type: Object as PropType<Record<string, () => void>>, required: true } },
  emits: { close: () => true },
  setup(props, { emit }) {
    const menu = shallowRef<HTMLElement | null>(null);
    usePopupKeys({ isOpen: () => props.show, close: () => emit('close'), menu: () => menu.value });
    const choose = (run: () => void) => {
      run();
      emit('close');
    };
    const row = ([name, run]: [string, () => void]) => h('button', { role: 'menuitem', onClick: () => choose(run) }, name);
    return () => (props.show ? h('div', { ref: menu, role: 'menu' }, Object.entries(props.rows).map(row)) : null);
  },
});
