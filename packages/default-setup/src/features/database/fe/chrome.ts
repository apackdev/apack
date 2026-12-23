import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { HardDriveDownload, History } from 'lucide-vue-next';
import type { DatabaseShape } from './state.ts';

const databaseChrome: SurfaceChrome<Value<DatabaseShape>> = {
  default: { label: 'Database Explorer', target: 'explorer' },
  menu: [
    { label: 'View Run History', icon: History, event: { type: 'VIEW_MODE.TOGGLE' }, iconColor: 'text-purple-400' },
    { separator: true, label: 'Backup & Restore', icon: HardDriveDownload, event: { type: 'VIEW_BACKUP' }, iconColor: 'text-green-400' },
  ],
  states: {
    explorer: {
      breadcrumb: { label: 'Database Explorer', target: 'explorer' },
    },
    backup: {
      breadcrumb: { label: 'Backup & Restore', target: 'backup' },
    },
  },
};

export default databaseChrome;
