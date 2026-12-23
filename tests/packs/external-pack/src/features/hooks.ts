// What the app runs with the pack: onInit at boot, onShutdown when it stops the pack
import { journal } from './memos/be/journal.ts';

export const onInit = () => journal.open();

export const onShutdown = () => journal.close();
