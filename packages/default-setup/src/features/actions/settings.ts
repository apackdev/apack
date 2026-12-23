import { list, object, text } from '@apackdev/sdk/define';

export const settings = {
  categories: list(object({ name: text(), color: text() }), {
    default: [
      { name: 'Utility', color: '#6B7280' },
      { name: 'Data Processing', color: '#3B82F6' },
      { name: 'Integration', color: '#10B981' },
      { name: 'Automation', color: '#F59E0B' },
      { name: 'Validation', color: '#EF4444' },
    ],
  }),
};
