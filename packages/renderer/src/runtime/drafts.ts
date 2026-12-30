// What was typed in this window and isn't saved, which the main process keeps on disk (`modules/drafts.ts` there). All of
// it is read before the page starts, since nothing that draws a draft waits for one.
import type { _HostBridge } from '@apackdev/sdk/fe';
import type { DraftStore } from '@apackdev/sdk/runtime';
import { windowPrompts } from '@/runtime/prompts';

// What a crash can lose. Any less would write down each word, and what a form that saves itself has saved by then
const GATHERED_FOR_MS = 1000;

/** Without it the page isn't in an app window, and nothing is kept */
const bridgeOf = () => (window as { electronAPI?: _HostBridge }).electronAPI?.drafts;

/** Deletes what was typed in any window, whatever they still hold of it: all data was erased, and the app is about to restart */
export const eraseDrafts = async (): Promise<void> => bridgeOf()?.erase();

/** Reads what was typed in this window before, and has the main process keep what is typed from then on */
export async function openDrafts(surface: string | undefined): Promise<DraftStore> {
  const bridge = bridgeOf();
  const drafts = new Map<string, unknown>();
  try {
    for (const [name, draft] of (await bridge?.read(surface)) ?? []) drafts.set(name, draft);
  } catch (error) {
    // They stay on disk, and the window is of use without them
    console.error("[drafts] What was typed before can't be read:", error);
  }

  /** Those whose file says something else than this window */
  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isFailing = false;

  function writeDown(): void {
    clearTimeout(timer);
    timer = undefined;
    const names = [...changed];
    changed.clear();
    for (const name of names) void keep(name);
  }

  async function keep(name: string): Promise<void> {
    try {
      await bridge?.keep(name, drafts.get(name));
      isFailing = false;
    } catch (error) {
      // Tried again with whatever is typed next
      changed.add(name);
      console.error("[drafts] What was typed can't be kept:", error);
      if (isFailing) return;
      isFailing = true;
      windowPrompts.notify({
        kind: 'warning',
        title: "Couldn't keep your unsaved changes",
        text: 'The disk may be full. Save your changes before you quit, or they are lost.',
      });
    }
  }

  // The window may close for good after either. The first comes before a page that is loaded again asks for its drafts
  window.addEventListener('beforeunload', writeDown);
  window.addEventListener('pagehide', writeDown);

  return {
    names: () => drafts.keys(),
    get: (name) => drafts.get(name),
    set(name, draft) {
      if (draft !== undefined) drafts.set(name, draft);
      else if (!drafts.delete(name)) return;
      changed.add(name);
      timer ??= setTimeout(writeDown, GATHERED_FOR_MS);
    },
  };
}
