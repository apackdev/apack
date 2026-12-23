// Monaco as far as the pack's editors reach it, with everything that was made in it. A model keeps what can be undone,
// and an editor the place its text is at.
import type { Monaco } from '@apackdev/ui/monaco/load';

export class FakeModel {
  readonly undone: string[] = [];
  readonly uri: { toString: () => string };
  disposed = false;
  private readonly changed = new Set<() => void>();
  private readonly disposing = new Set<() => void>();

  constructor(
    private text: string,
    readonly language: string,
    path: string,
  ) {
    this.uri = { toString: () => path };
  }
  getValue = () => this.text;
  getEOL = () => '\n';
  getPositionAt = (offset: number) => ({ lineNumber: 1, column: offset });
  pushStackElement() {}
  pushEditOperations(_before: null, [{ range, text }]: [{ range: { startColumn: number; endColumn: number }; text: string }]) {
    this.undone.push(this.text);
    this.text = this.text.slice(0, range.startColumn) + text + this.text.slice(range.endColumn);
    this.changed.forEach((listener) => listener());
  }
  /** The user types `text` at the end */
  type(text: string) {
    const end = this.text.length;
    this.pushEditOperations(null, [{ range: { startColumn: end, endColumn: end }, text }]);
  }
  onDidChangeContent = (listener: () => void) => this.changed.add(listener);
  onWillDispose = (listener: () => void) => this.disposing.add(listener);
  dispose() {
    this.disposing.forEach((listener) => listener());
    this.disposed = true;
  }
}

export class FakeEditor {
  model: FakeModel | null = null;
  /** `field` is where the user types */
  constructor(readonly field = document.createElement('textarea')) {}
  /** The line its text is scrolled to */
  line = 1;
  options: Record<string, unknown> = {};
  decorations: string[] = [];
  disposed = false;
  addAction() {}
  onDidBlurEditorWidget() {}
  layout() {}
  updateOptions(options: Record<string, unknown>) {
    this.options = { ...this.options, ...options };
  }
  setModel(model: FakeModel | null) {
    this.model = model;
    this.line = 1;
    this.decorations = [];
  }
  saveViewState = () => this.line;
  restoreViewState(line: number | null) {
    this.line = line ?? 1;
  }
  getVisibleRanges = () => [{ startLineNumber: this.line }];
  getTopForLineNumber = (line: number) => line;
  setScrollTop(top: number) {
    this.line = top;
  }
  createDecorationsCollection = () => ({
    set: (decorations: { range: { startLineNumber: number }; options: { before: { content: string } } }[]) => {
      this.decorations = decorations.map(({ range, options }) => `${range.startLineNumber}: ${options.before.content}`);
    },
  });
  dispose() {
    if (this.model?.disposed) throw new Error('The editor outlived its model');
    this.disposed = true;
  }
}

export class FakeDiffEditor {
  readonly modified = new FakeEditor();
  options: Record<string, unknown> = {};
  disposed = false;
  setModel({ modified }: { modified: FakeModel }) {
    this.modified.setModel(modified);
  }
  getModifiedEditor = () => this.modified;
  revealFirstDiff() {}
  updateOptions() {}
  dispose() {
    this.modified.dispose();
    this.disposed = true;
  }
}

export function fakeMonaco() {
  const models: FakeModel[] = [];
  const editors: FakeEditor[] = [];
  const diffs: FakeDiffEditor[] = [];
  /** What each script may name, by the file it is declared in */
  const libs = new Map<string, string>();
  const monaco = {
    editor: {
      createModel(text: string, language: string, path = `inmemory://${models.length}`) {
        if (models.some((model) => !model.disposed && model.uri.toString() === path)) throw new Error(`There is a model of ${path}`);
        const model = new FakeModel(text, language, path);
        models.push(model);
        return model;
      },
      create(element: HTMLElement, { model, ...options }: Record<string, unknown> & { model: FakeModel | null }) {
        const editor = new FakeEditor(element.appendChild(document.createElement('textarea')));
        editor.model = model;
        editor.options = options;
        editors.push(editor);
        return editor;
      },
      createDiffEditor(_element: HTMLElement, options: Record<string, unknown>) {
        const diff = new FakeDiffEditor();
        diff.options = options;
        diffs.push(diff);
        return diff;
      },
    },
    typescript: {
      typescriptDefaults: {
        addExtraLib(text: string, path: string) {
          libs.set(path, text);
          return { dispose: () => libs.get(path) === text && libs.delete(path) };
        },
      },
    },
    Uri: { file: (path: string) => `file://${path}` },
    KeyMod: {},
    KeyCode: {},
  };
  return { monaco: monaco as unknown as Monaco, models, editors, diffs, libs };
}
