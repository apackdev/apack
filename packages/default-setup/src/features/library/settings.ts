import { list, object, optional, text } from '@apackdev/sdk/define';

export const settings = {
  tags: list(object({ name: text(), color: optional(text()) }), {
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
