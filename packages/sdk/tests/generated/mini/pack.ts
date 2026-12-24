import { definePack } from '../../../src/define/index.ts';
import { memos } from './src/features/memos/feature.ts';
import { notes } from './src/features/notes/feature.ts';
import { assistant } from './src/settings.ts';

export default definePack({
  id: 'mini',
  name: 'Mini',
  features: { notes, memos },
  settings: { assistant: { title: 'Assistant', fields: assistant } },
});
