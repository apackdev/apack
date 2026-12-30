// What goes on in the app that ends with it, from every feature that says so (`underWay` of its definition): what a person
// sees before the app starts again.
import type { ShellOptions } from './types.ts';
import { featuresWith, followInEach } from './window-views.ts';

export interface UnderWay {
  /** A line for each thing, and one for each feature that couldn't say */
  readonly lines: readonly string[];
  /** Whether every feature has said by now */
  readonly isComplete: boolean;
}

/** Tells it now and whenever it changes, until what this returns is called */
export function followUnderWay(options: Pick<ShellOptions, 'catalog' | 'client'>, tell: (now: UnderWay) => void): () => void {
  const said = new Map<string, readonly string[]>();
  const tellNow = () => {
    const refs = featuresWith('underWay', options.catalog).map(({ ref }) => ref as string);
    for (const ref of said.keys()) if (!refs.includes(ref)) said.delete(ref);
    const each = refs.map((ref) => said.get(ref));
    // The same thing twice, such as two runs of one flow, is one line
    tell({ lines: [...new Set(each.flatMap((lines) => lines ?? []))], isComplete: !each.includes(undefined) });
  };
  const stop = followInEach('underWay', options, ({ ref, label }, update) => {
    said.set(ref, update.ok ? (update.value as readonly string[]) : [`Couldn't check ${label}: ${update.error}`]);
    tellNow();
  });
  // A pack that starts or stops changes who has to say
  const stopCatalog = options.catalog.subscribe(tellNow);
  tellNow();
  return () => {
    stopCatalog();
    stop();
  };
}
