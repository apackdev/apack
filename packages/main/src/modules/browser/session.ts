import { session, type Session } from 'electron';

/** The session of the in-app browser's pages: what sites keep is apart from what the app's own pages do */
export const browserSession = (): Session => session.fromPartition('persist:browser');
