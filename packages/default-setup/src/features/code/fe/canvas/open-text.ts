import { computed, defineComponent, getCurrentScope, onScopeDispose, watch } from 'vue';
import type { editor } from 'monaco-editor';
import { getLanguageFromPath } from '@apackdev/ui/monaco/languages';
import type { Monaco } from '@apackdev/ui/monaco/load';
import { bindModelText } from '@apackdev/ui/monaco/text';
import { focusUnlessCovered } from '@apackdev/sdk/fe';
import type { Read } from '@apackdev/state';
import { useState } from '#generated/fe.ts';
import type { TabOf } from '../tabs/tabs.ts';

/** A text as the editor shows it */
export interface ShownText {
  model: editor.ITextModel;
  isReadOnly: boolean;
  /** Where it was left */
  view: editor.ICodeEditorViewState | null;
}

interface Props {
  tab: Read<TabOf<'file'>>;
  isInFront: boolean;
  monaco: Monaco;
  editor: editor.IStandaloneCodeEditor;
  show: (text: ShownText) => void;
}

/**
 * The text of one open file in the editor that all of them share. It draws nothing of its own. The text is read into the
 * editor the first time its tab is in front, and stays until the tab closes, with what can be undone in it.
 */
export const OpenText = defineComponent(
  (props: Props) => {
    const { child } = useState('code');
    const { tab, monaco, editor } = props;
    const { state: file, send } = useState(() => child('file', tab.id));

    const text = computed(() => {
      const read = file.value?.data;
      return read?.kind === 'other-encoding' && !read.text ? read.content : read?.text?.text;
    });
    const isReadOnly = computed(() => file.value !== undefined && file.value.data.text === undefined);

    const scope = getCurrentScope()!;
    let shown: ShownText | undefined;
    function readIn(first: string): ShownText {
      const model = monaco.editor.createModel(first, getLanguageFromPath(tab.path), monaco.Uri.file(tab.path));
      scope.run(() => {
        onScopeDispose(() => model.dispose());
        bindModelText(
          model,
          () => text.value ?? model.getValue(),
          (typed) => send({ type: 'TYPED', text: typed }),
        );
      });
      return { model, isReadOnly: false, view: null };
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
        focusUnlessCovered(() => editor.focus());
        send({ type: 'WENT' });
      },
      { immediate: true, flush: 'post' },
    );
    return () => null;
  },
  { name: 'OpenText', props: ['tab', 'isInFront', 'monaco', 'editor', 'show'] },
);
