// What goes on in the app that ends with it: what the features say does, and the downloads of the in-app browser, which
// the main process has.
import { computed, onScopeDispose, shallowRef, type ComputedRef } from 'vue';
import { followUnderWay, type UnderWay } from '@apackdev/host/fe';
import type { BrowserDownload } from '@apackdev/sdk/fe';
import { windowCatalog } from '@/runtime/catalog';
import { feClient } from '@/transport/client';

const nameOf = ({ path }: BrowserDownload) => path.split(/[\\/]/).at(-1);

/** What goes on now, for as long as the calling scope runs */
export function useUnderWay(): ComputedRef<UnderWay> {
  const features = shallowRef<UnderWay>({ lines: [], isComplete: false });
  onScopeDispose(
    followUnderWay({ catalog: windowCatalog, client: feClient }, (now) => {
      features.value = now;
    }),
  );

  const browser = window.electronAPI?.browser;
  const downloads = shallowRef<readonly BrowserDownload[] | undefined>(browser ? undefined : []);
  void browser?.getState().then((state) => {
    downloads.value ??= state.downloads;
  });
  onScopeDispose(
    browser?.onDownloads((now) => {
      downloads.value = now;
    }) ?? (() => {}),
  );

  return computed(() => ({
    lines: [
      ...features.value.lines,
      ...(downloads.value ?? []).filter(({ state }) => state === 'progressing').map((download) => `The download of “${nameOf(download)}”`),
    ],
    isComplete: features.value.isComplete && downloads.value !== undefined,
  }));
}
