import TaskItem, { type TaskItemOptions } from '@tiptap/extension-task-item';

interface TextTaskOptions extends TaskItemOptions {
  /** The text is only read, and its boxes say how far it is */
  readOnly: boolean;
}

/**
 * A task in a text. Its box has the keys to itself, as the other buttons in a text have: Tab goes on from it, where the
 * text would take that for an indent, and the box that is ticked keeps the focus, with the next one a Tab away.
 */
export const TextTask = TaskItem.extend<TextTaskOptions>({
  addOptions() {
    return { ...this.parent!(), readOnly: false };
  },
  addNodeView() {
    const { readOnly } = this.options;
    const draw = this.parent!()!;
    return (props) => {
      const { editor, getPos } = props;
      const view = draw(props);
      const task = view.dom as HTMLElement;
      const box = task.querySelector('input')!;
      box.disabled = readOnly;
      // Ahead of the extension, which gives the focus to the text. That stays so for a press with the mouse, which the text can undo
      task.addEventListener(
        'change',
        (event) => {
          if (event.target !== box || document.activeElement !== box || !editor.isEditable) return;
          event.stopPropagation();
          const at = getPos();
          if (at !== undefined) editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'checked', box.checked));
        },
        true,
      );
      return { ...view, stopEvent: ({ target }) => target === box };
    };
  },
}).configure({ nested: true, a11y: { checkboxLabel: ({ firstChild }) => firstChild?.textContent || 'Empty task' } });
