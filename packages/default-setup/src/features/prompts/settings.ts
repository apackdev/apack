import { list, object, text } from '@apackdev/sdk/define';

export const settings = {
  categories: list(object({ name: text(), color: text() }), {
    default: [
      { name: 'General', color: '#6B7280' },
      { name: 'Creative', color: '#A855F7' },
      { name: 'Technical', color: '#3B82F6' },
      { name: 'Analysis', color: '#10B981' },
      { name: 'Communication', color: '#F59E0B' },
    ],
  }),
};
