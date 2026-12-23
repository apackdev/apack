// The kit's diff as its two texts, for a spec in jsdom, which can't draw Monaco
import { defineComponent, h } from 'vue';

export default defineComponent({
  props: { original: { type: String, required: true }, modified: { type: String, required: true }, label: String },
  emits: ['update:modified'],
  setup:
    (props, { emit }) =>
    () =>
      h('div', { 'role': 'group', 'aria-label': props.label }, [
        h('pre', props.original),
        h('textarea', {
          'aria-label': `${props.label}: after`,
          'value': props.modified,
          'onInput': (event: Event) => emit('update:modified', (event.target as HTMLTextAreaElement).value),
        }),
      ]),
});
