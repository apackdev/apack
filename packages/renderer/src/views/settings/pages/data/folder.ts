import { ref, watch, type Ref } from 'vue';
import { HOST } from '@apackdev/host/fe';
import { surfaceStorage } from '@apackdev/sdk/fe';

const storage = surfaceStorage(HOST.settings);

/** The folder a field names, which it still does the next time the app runs */
export function useFolder(name: 'backup-folder' | 'restore-folder'): Ref<string> {
  const folder = ref(storage.get(name) ?? '');
  watch(folder, (path) => storage.set(name, path), { flush: 'sync' });
  return folder;
}
