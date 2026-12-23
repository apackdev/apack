import { definePack } from '../../../src/define/index.ts';
import { memos } from './features/memos/feature.ts';
import { notes } from './features/notes/feature.ts';
import { assistant } from './settings.ts';

export default definePack({
  id: 'mini',
  name: 'Mini',
  features: { notes, memos },
  settings: { assistant: { title: 'Assistant', fields: assistant } },
});
