// What the user can set for Pages. In a file of its own, since commands read it.
import { choice, list, object, optional, text } from '@apackdev/sdk/define';

export const settings = {
  tasksAt: choice({
    options: { left: 'Left', right: 'Right' },
    control: 'segmented',
    default: 'left',
    label: 'Task list position',
    help: 'Where the list appears when a task is open.',
  }),
  /**
   * The colours of tags. A page may have a tag that isn't here, which has none. `TagList.vue` draws them, since the pages
   * that have a tag take part in what is done to it
   */
  tags: list(object({ name: text(), color: optional(text({ control: 'color' })) }), {
    readOnly: true,
    default: [
      { name: 'Reference', color: '#3B82F6' },
      { name: 'Tutorial', color: '#10B981' },
      { name: 'Template', color: '#A855F7' },
      { name: 'Research', color: '#F59E0B' },
      { name: 'Archive', color: '#6B7280' },
      { name: 'Important', color: '#EF4444' },
    ],
  }),
};
