// What this window tells the person at it and asks them, in order, for the one component that draws it
// (`views/prompts/ShellPrompts.vue`).
import { shallowReactive } from 'vue';
import type { Confirmation, Notice, Question, ShellPrompts } from '@apackdev/sdk/fe';

/** A question with what answers it. Its `key` tells it from the next, which is drawn afresh */
export type AskedPrompt =
  | (Confirmation & { kind: 'confirm'; key: number; settle(isChosen: boolean): void })
  | (Question & { kind: 'ask'; key: number; settle(answer: string | undefined): void });

export type ShownNotice = Notice & { key: number };

export interface WindowPrompts extends ShellPrompts {
  /** What was asked and has no answer yet. The first is open, and the others wait behind it */
  readonly asked: readonly AskedPrompt[];
  /** What is told, the newest last */
  readonly notices: readonly ShownNotice[];
  dismiss(notice: ShownNotice): void;
  /** Answers what is open and what waits as if the person had backed out, and whatever is asked from now on */
  close(): void;
}

/** As many notices as fit a small window. The next one takes the place of the oldest */
const MOST_NOTICES = 5;

export function createPrompts(): WindowPrompts {
  const asked = shallowReactive<AskedPrompt[]>([]);
  const notices = shallowReactive<ShownNotice[]>([]);
  let keys = 0;
  let isClosed = false;

  const remove = <T>(list: T[], item: T) => {
    const index = list.indexOf(item);
    if (index !== -1) list.splice(index, 1);
  };

  function put<T>(prompt: (key: number, settle: (answer: T) => void) => AskedPrompt, backedOut: T): Promise<T> {
    if (isClosed) return Promise.resolve(backedOut);
    return new Promise((resolve) => {
      const open: AskedPrompt = prompt(++keys, (answer) => {
        remove(asked, open);
        resolve(answer);
      });
      asked.push(open);
    });
  }

  const dismiss = (notice: ShownNotice) => remove(notices, notice);

  return {
    asked,
    notices,
    notify(notice) {
      // The same again is shown once, as if it had just been said
      const same = notices.find(({ kind, title, text }) => kind === notice.kind && title === notice.title && text === notice.text);
      if (same) dismiss(same);
      const shown: ShownNotice = { ...notice, key: ++keys };
      notices.push(shown);
      if (notices.length > MOST_NOTICES) notices.shift();
      return () => dismiss(shown);
    },
    confirm: (confirmation) => put<boolean>((key, settle) => ({ ...confirmation, kind: 'confirm', key, settle }), false),
    ask: (question) => put<string | undefined>((key, settle) => ({ ...question, kind: 'ask', key, settle }), undefined),
    dismiss,
    close() {
      isClosed = true;
      for (const prompt of asked.slice()) {
        if (prompt.kind === 'confirm') prompt.settle(false);
        else prompt.settle(undefined);
      }
    },
  };
}

export const windowPrompts = createPrompts();
