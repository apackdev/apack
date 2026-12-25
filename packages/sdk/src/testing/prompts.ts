import type { Confirmation, Notice, Question, ShellPrompts } from '../fe/prompts.ts';

/** The window's prompts in a test: what was told and asked, in order, and the answers the test gives */
export interface FakePrompts extends ShellPrompts {
  /** What was told and not taken away since */
  readonly notices: Notice[];
  readonly confirmations: Confirmation[];
  readonly questions: Question[];
}

/** Without an answer a confirmation is refused and a question left, as by a person who backs out. One can be given later, as a promise */
export function fakePrompts(
  answers: {
    confirm?: boolean | ((confirmation: Confirmation) => boolean | Promise<boolean>);
    ask?: string | ((question: Question) => string | undefined);
  } = {},
): FakePrompts {
  const notices: Notice[] = [];
  const confirmations: Confirmation[] = [];
  const questions: Question[] = [];
  return {
    notices,
    confirmations,
    questions,
    notify(notice) {
      notices.push(notice);
      return () => {
        const at = notices.indexOf(notice);
        if (at !== -1) notices.splice(at, 1);
      };
    },
    async confirm(confirmation) {
      confirmations.push(confirmation);
      return typeof answers.confirm === 'function' ? answers.confirm(confirmation) : (answers.confirm ?? false);
    },
    async ask(question) {
      questions.push(question);
      return typeof answers.ask === 'function' ? answers.ask(question) : answers.ask;
    },
  };
}
