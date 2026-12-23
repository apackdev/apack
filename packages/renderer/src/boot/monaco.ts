// What the window gives Monaco: its workers, which only a bundler can name, and a head start. Monaco itself is loaded by
// the first editor to open (`@apackdev/ui/monaco/load`), and nothing a window starts with may import it: the build
// refuses that and says who did (`scripts/start-graph.ts`).
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import CssWorker from 'monaco-editor/esm/vs/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/esm/vs/language/html/html.worker?worker';
import { loadMonaco } from '@apackdev/ui/monaco/load';
import TypeScriptWorker from './typescript.worker.ts?worker';

self.MonacoEnvironment = {
  getWorker(_module, label) {
    if (label === 'json') return new JsonWorker();
    if (['css', 'scss', 'less'].includes(label)) return new CssWorker();
    if (['html', 'handlebars', 'razor'].includes(label)) return new HtmlWorker();
    if (['typescript', 'javascript'].includes(label)) return new TypeScriptWorker();
    return new EditorWorker();
  },
};

/** How long a window has been up before it uses a moment it has nothing to do in for Monaco */
const HEAD_START_MS = 5_000;

/** Loads Monaco once the window is quiet, so the first editor opens at once. An editor that comes sooner loads it itself. */
export function loadMonacoWhenIdle(): void {
  setTimeout(() => requestIdleCallback(() => loadMonaco().catch(() => {})), HEAD_START_MS);
}
