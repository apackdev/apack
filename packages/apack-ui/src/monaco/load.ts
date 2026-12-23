// Monaco, which every code editor of the app is. It is about as large as everything else a window loads, so nothing
// imports it while a window starts: the first editor to open loads it, or the window does once it has nothing else to
// do (`renderer/src/boot/monaco.ts`). Its types come from an `import type`, which loads nothing.
import { setUpLanguages } from './languages.ts';
import { followAppTheme } from './internal/theme.ts';

export type Monaco = typeof import('monaco-editor');

let loading: Promise<Monaco> | undefined;

/**
 * Monaco, loaded and set up the first time it is asked for. A failure is the answer for as long as the page lives: a
 * browser keeps what became of a module, one that failed included, so only the window loaded again can have it.
 */
export function loadMonaco(): Promise<Monaco> {
  loading ??= import('monaco-editor').then((monaco) => {
    setUpLanguages(monaco);
    followAppTheme(monaco);
    return monaco;
  });
  return loading;
}
