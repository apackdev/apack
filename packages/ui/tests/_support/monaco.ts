import type { Monaco } from '../../src/monaco/load.ts';

interface Edit {
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number };
  text: string;
}

/** A Monaco model's text, how it is edited and who hears of it. `setValue`, which drops the undo stack, is left out. */
export class FakeModel {
  private text: string;
  private undone: string[] = [];
  private readonly changed = new Set<() => void>();
  private readonly disposing = new Set<() => void>();
  disposed = false;
  language: string;
  readonly uri: { toString: () => string };

  constructor(text: string, language: string, uri: string) {
    this.text = text;
    this.language = language;
    this.uri = { toString: () => uri };
  }
  getValue = () => this.text;
  getEOL = () => '\n';
  getPositionAt(offset: number) {
    const before = this.text.slice(0, offset).split('\n');
    return { lineNumber: before.length, column: before.at(-1)!.length + 1 };
  }
  private offsetAt(lineNumber: number, column: number): number {
    return (
      this.text
        .split('\n')
        .slice(0, lineNumber - 1)
        .reduce((sum, line) => sum + line.length + 1, 0)
      + column
      - 1
    );
  }
  pushStackElement() {}
  pushEditOperations(_before: null, edits: Edit[]) {
    if (this.disposed) throw new Error('The model is disposed');
    this.undone.push(this.text);
    for (const { range, text } of edits) {
      this.edits.push(text);
      this.text =
        this.text.slice(0, this.offsetAt(range.startLineNumber, range.startColumn))
        + text
        + this.text.slice(this.offsetAt(range.endLineNumber, range.endColumn));
    }
    for (const listener of this.changed) listener();
  }
  /** What was put in by each edit */
  readonly edits: string[] = [];
  /** The user types `text` at the end */
  type(text: string) {
    const end = this.getPositionAt(this.text.length);
    const range = { startLineNumber: end.lineNumber, startColumn: end.column, endLineNumber: end.lineNumber, endColumn: end.column };
    this.pushEditOperations(null, [{ range, text }]);
  }
  undo() {
    this.text = this.undone.pop()!;
    for (const listener of this.changed) listener();
  }
  onDidChangeContent = (listener: () => void) => this.changed.add(listener);
  /** Nothing here has colors, so none change */
  onDidChangeTokens = () => ({ dispose() {} });
  onWillDispose = (listener: () => void) => this.disposing.add(listener);
  dispose() {
    for (const listener of this.disposing) listener();
    this.disposed = true;
  }
}

/** One side of a diff: what it is called, whether Tab stops at it, and how wide its text is */
export class FakeSide {
  options: Record<string, unknown> = {};
  private width = 400;
  private readonly changed = new Set<() => void>();
  getOption = (name: string) => this.options[name];
  getLayoutInfo = () => ({ contentWidth: this.width });
  onDidChangeConfiguration = (listener: () => void) => this.changed.add(listener);
  updateOptions(options: Record<string, unknown>) {
    this.options = { ...this.options, ...options };
    for (const listener of this.changed) listener();
  }
  layOut(contentWidth: number) {
    this.width = contentWidth;
    for (const listener of this.changed) listener();
  }
}

/** An editor as a field that takes Tab, and takes Escape while a suggestion is open: a key it uses goes no further */
export class FakeEditor {
  readonly field = document.createElement('textarea');
  readonly blurred = new Set<() => void>();
  suggesting = false;
  disposed = false;
  model?: FakeModel | { original: FakeModel; modified: FakeModel };
  options: Record<string, unknown>;
  readonly sides = { original: new FakeSide(), modified: new FakeSide() };
  getOriginalEditor = () => this.sides.original;
  getModifiedEditor = () => this.sides.modified;

  constructor(element: HTMLElement, options: Record<string, unknown> & { model?: FakeModel }) {
    this.options = options;
    this.model = options.model;
    element.append(this.field);
    this.updateOptions({});
    this.field.addEventListener('blur', () => this.blurred.forEach((listener) => listener()));
    this.field.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' ? !this.suggesting : event.key !== 'Tab') return;
      this.suggesting = false;
      event.preventDefault();
      event.stopPropagation();
    });
  }
  updateOptions(options: Record<string, unknown>) {
    this.options = { ...this.options, ...options };
    this.field.ariaLabel = String(this.options.ariaLabel);
    this.field.readOnly = this.options.readOnly === true;
  }
  setModel(model: FakeEditor['model']) {
    this.model = model;
  }
  revealFirstDiff() {}
  onDidBlurEditorWidget = (listener: () => void) => this.blurred.add(listener);
  dispose() {
    if (this.model instanceof FakeModel ? this.model.disposed : this.model?.modified.disposed) {
      throw new Error('The editor outlived its model');
    }
    this.disposed = true;
    this.field.remove();
  }
}

/** Monaco as far as the kit reaches it, with everything that was made in it */
export function fakeMonaco() {
  const models: FakeModel[] = [];
  const editors: FakeEditor[] = [];
  const libs = new Map<string, string>();
  const defaults = {
    setDiagnosticsOptions() {},
    addExtraLib(text: string, path: string) {
      if (libs.get(path) === text) return { dispose() {} };
      libs.set(path, text);
      return { dispose: () => libs.get(path) === text && libs.delete(path) };
    },
  };
  const createEditor = (element: HTMLElement, options: Record<string, unknown>) => {
    const editor = new FakeEditor(element, options);
    editors.push(editor);
    return editor;
  };
  const monaco = {
    editor: {
      EditorOption: { ariaLabel: 'ariaLabel', tabIndex: 'tabIndex' },
      createModel(text: string, language: string) {
        const model = new FakeModel(text, language, `inmemory://model/${models.length + 1}`);
        models.push(model);
        return model;
      },
      setModelLanguage(model: FakeModel, language: string) {
        model.language = language;
      },
      create: createEditor,
      createDiffEditor: createEditor,
      addKeybindingRule() {},
    },
    KeyMod: {},
    KeyCode: {},
    typescript: { typescriptDefaults: defaults, javascriptDefaults: defaults },
    html: { htmlDefaults: { options: {}, setOptions() {} } },
  };
  return { monaco: monaco as unknown as Monaco, models, editors, libs };
}
