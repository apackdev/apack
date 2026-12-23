// The files the in-app browser's pages gave since the app started. They belong to no window: each window of the browser
// lists them all.
import type { DownloadItem, Session } from 'electron';
import type { BrowserDownload } from '@apackdev/sdk/fe';

/** How many are listed. Of those that are done the oldest go for the ones after. */
const LISTED = 50;

export function listDownloads(session: Session, changed: (downloads: BrowserDownload[]) => void) {
  let last = 0;
  /** The newest first */
  let listed: BrowserDownload[] = [];
  const underWay = new Map<number, DownloadItem>();

  const setListed = (next: BrowserDownload[]) => {
    listed = next.filter(({ id }, at) => at < LISTED || underWay.has(id));
    changed(listed);
  };
  const without = (id: number) => listed.filter((download) => download.id !== id);

  session.on('will-download', (_event, item) => {
    const id = ++last;
    underWay.set(id, item);
    const look = () => {
      const path = item.getSavePath();
      const state = item.getState();
      // Until the person has said where it goes, or that it doesn't, there is nothing to list
      if (path === '') return;
      if (state === 'cancelled') return setListed(without(id));
      const now = { id, path, state, received: item.getReceivedBytes(), total: item.getTotalBytes() };
      const isListed = listed.some((download) => download.id === id);
      setListed(isListed ? listed.map((download) => (download.id === id ? now : download)) : [now, ...listed]);
    };
    item.on('updated', look);
    item.once('done', () => {
      underWay.delete(id);
      look();
    });
  });

  return {
    list: () => listed,
    remove(id: number): void {
      // One under way leaves the list as it says that it is cancelled
      const item = underWay.get(id);
      if (item) item.cancel();
      else setListed(without(id));
    },
  };
}
