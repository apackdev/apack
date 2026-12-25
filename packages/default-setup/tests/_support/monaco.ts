// Monaco as far as the kit's editors and the pack's reach it, with everything that was made in it. A model keeps what can
// be undone, and an editor the place its text is at. A spec puts it in the place of the package itself:
//
//   vi.mock('monaco-editor', async () => (await import('…/_support/monaco.ts')).monaco);
//
// That is the one import every editor's Monaco comes through. The kit's `loadMonaco` is not: the pack imports it by name,
// and the kit's own editors by whatever file the kit's build put it in.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';

// Monaco is drawn in the window's colours as it arrives, and a page has none of its own
const colors = document.createElement('style');
colors.textContent = fs.readFileSync(createRequire(import.meta.url).resolve('@apackdev/ui/tokens.css'), 'utf-8');
document.head.append(colors);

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
  /** Nothing here has colors, so none change */
  onDidChangeTokens = () => ({ dispose() {} });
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
  /** Its actions, which Monaco lists for the window until each is taken out: the end of the editor does not do it */
  readonly actions = new Set<string>();
  addAction({ id }: { id: string }) {
    this.actions.add(id);
    return { dispose: () => this.actions.delete(id) };
  }
  onDidBlurEditorWidget() {}
  layout() {}
  updateOptions(options: Record<string, unknown>) {
    this.options = { ...this.options, ...options };
  }
  getOption = (name: string) => this.options[name];
  getLayoutInfo = () => ({ contentWidth: 400 });
  onDidChangeConfiguration() {}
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
  /** Where the caret was put */
  at: { lineNumber: number; column: number } | undefined;
  setPosition(place: { lineNumber: number; column: number }) {
    this.at = place;
  }
  revealLineInCenter(line: number) {
    this.line = line;
  }
  focus() {
    this.field.focus();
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
  readonly original = new FakeEditor();
  readonly modified = new FakeEditor();
  options: Record<string, unknown> = {};
  disposed = false;
  setModel({ modified }: { modified: FakeModel }) {
    this.modified.setModel(modified);
  }
  getOriginalEditor = () => this.original;
  getModifiedEditor = () => this.modified;
  revealFirstDiff() {}
  updateOptions() {}
  dispose() {
    this.modified.dispose();
    this.disposed = true;
  }
}

/** What was made in Monaco. A window keeps the Monaco it loads, so a spec has one for all its cases and empties it for each */
export const fake = {
  models: [] as FakeModel[],
  editors: [] as FakeEditor[],
  diffs: [] as FakeDiffEditor[],
  /** What each script may name, by the file it is declared in */
  libs: new Map<string, string>(),
  empty() {
    for (const made of [this.models, this.editors, this.diffs]) made.length = 0;
    this.libs.clear();
  },
};

const scriptDefaults = {
  setDiagnosticsOptions() {},
  addExtraLib(text: string, path: string) {
    fake.libs.set(path, text);
    return { dispose: () => fake.libs.get(path) === text && fake.libs.delete(path) };
  },
};

/** What `import('monaco-editor')` answers */
export const monaco = {
  editor: {
    EditorOption: { ariaLabel: 'ariaLabel', tabIndex: 'tabIndex' },
    defineTheme() {},
    setTheme() {},
    addKeybindingRule() {},
    createModel(text: string, language: string, path = `inmemory://${fake.models.length}`) {
      if (fake.models.some((model) => !model.disposed && model.uri.toString() === path)) throw new Error(`There is a model of ${path}`);
      const model = new FakeModel(text, language, path);
      fake.models.push(model);
      return model;
    },
    create(element: HTMLElement, { model, ...options }: Record<string, unknown> & { model: FakeModel | null }) {
      const editor = new FakeEditor(element.appendChild(document.createElement('textarea')));
      editor.model = model;
      editor.options = options;
      fake.editors.push(editor);
      return editor;
    },
    createDiffEditor(_element: HTMLElement, options: Record<string, unknown>) {
      const diff = new FakeDiffEditor();
      diff.options = options;
      fake.diffs.push(diff);
      return diff;
    },
  },
  typescript: { typescriptDefaults: scriptDefaults, javascriptDefaults: scriptDefaults },
  html: { htmlDefaults: { options: {}, setOptions() {} } },
  Uri: { file: (path: string) => `file://${path}` },
  KeyMod: {},
  KeyCode: {},
};
