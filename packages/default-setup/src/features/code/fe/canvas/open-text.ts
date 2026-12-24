import { computed, defineComponent, getCurrentScope, onScopeDispose, watch } from 'vue';
import type { editor } from 'monaco-editor';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import type { Monaco } from '@apackdev/ui/monaco/load';
import { setScriptLibs, useDslLibs } from '@apackdev/ui/monaco/scripts';
import { bindModelText } from '@apackdev/ui/monaco/text';
import type { Read } from '@apackdev/state';
import { useState } from '#generated/fe.ts';
import type { TabOf } from '../tabs/tabs.ts';

/** A text as the editor shows it */
export interface ShownText {
  model: editor.ITextModel;
  isScript: boolean;
  isReadOnly: boolean;
  /** Where it was left */
  view: editor.ICodeEditorViewState | null;
}

interface Props {
  tab: Read<TabOf<'file'> | TabOf<'script'>>;
  isInFront: boolean;
  monaco: Monaco;
  editor: editor.IStandaloneCodeEditor;
  show: (text: ShownText) => void;
}

/**
 * The text of one open tab in the editor that all of them share. It draws nothing of its own. The text is read into the
 * editor the first time its tab is in front, and stays until the tab closes, with what can be undone in it.
 */
export const OpenText = defineComponent(
  (props: Props) => {
    const { child } = useState('code');
    const { tab, monaco, editor } = props;
    const { state: file, send: sendFile } = useState(() => child('file', tab.id));
    const { state: script, send: sendScript } = useState(() => child('script', tab.id));

    const text = computed(() => {
      const read = file.value?.data;
      if (read?.kind === 'other-encoding' && !read.text) return read.content;
      return (read ?? script.value?.data)?.text?.text;
    });
    const isReadOnly = computed(() => file.value !== undefined && file.value.data.text === undefined);
    const typed = (next: string) => (tab.kind === 'file' ? sendFile : sendScript)({ type: 'TYPED', text: next });

    const scope = getCurrentScope()!;
    let shown: ShownText | undefined;
    function readIn(first: string): ShownText {
      const [language, name] = tab.kind === 'file' ? [getLanguageFromPath(tab.path), tab.path] : ['typescript', `${tab.of}:${tab.id}`];
      const model = monaco.editor.createModel(first, language, monaco.Uri.file(name));
      scope.run(() => {
        onScopeDispose(() => model.dispose());
        bindModelText(model, () => text.value ?? model.getValue(), typed);
        if (tab.kind !== 'script') return;
        const libs = useDslLibs(tab.of, () => script.value?.data.params);
        watch(libs, (declared) => setScriptLibs(monaco, model, declared), { immediate: true });
      });
      return { model, isScript: tab.kind === 'script', isReadOnly: false, view: null };
    }

    const place = computed(() => file.value?.data.goTo);
    watch(
      [() => props.isInFront && text.value !== undefined, isReadOnly, place],
      ([isShown, readonly, to], [wasShown, wasReadonly]) => {
        if (!isShown) return;
        shown ??= readIn(text.value!);
        shown.isReadOnly = readonly;
        if (!wasShown || readonly !== wasReadonly) props.show(shown);
        if (!to) return;
        editor.revealLineInCenter(to.line);
        editor.setPosition({ lineNumber: to.line, column: to.column });
        editor.focus();
        sendFile({ type: 'WENT' });
      },
      { immediate: true, flush: 'post' },
    );
    return () => null;
  },
  { name: 'OpenText', props: ['tab', 'isInFront', 'monaco', 'editor', 'show'] },
);
