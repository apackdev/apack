// The kit's code editor as a plain field, for a spec in jsdom, which can't draw Monaco:
// `vi.mock('@apackdev/ui/design/CodeEditor', () => import('…/_support/code-editor.ts'))`
import { defineComponent, h } from 'vue';

export default defineComponent({
  props: { value: { type: String, required: true }, label: String, readonly: Boolean },
  emits: ['update:value', 'save'],
  setup:
    (props, { emit }) =>
    () =>
      h('textarea', {
        'aria-label': props.label,
        'value': props.value,
        'readonly': props.readonly,
        'onInput': (event: Event) => emit('update:value', (event.target as HTMLTextAreaElement).value),
      }),
});
