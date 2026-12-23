// Answering several questions in turn: each keeps what was chosen and written for it as the user goes back and forth
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import QuestionInput from '#extensions/blocks/input/QuestionInput.vue';
import { button, mount, press, unmountAll } from '../../_support/page.ts';

afterEach(unmountAll);

const options = (...labels: string[]) => labels.map((label) => ({ id: label, label }));
const words = () => document.querySelector('textarea')!;
const chosen = () => [...document.querySelectorAll('[aria-pressed="true"]')].map((option) => option.textContent!.trim());

async function click(name: string) {
  button(name).focus();
  await press('Enter');
}
async function write(text: string) {
  words().value = text;
  words().dispatchEvent(new Event('input'));
  await nextTick();
}

it('keeps the answer to a question the user goes back to, whether chosen or written, and submits each by its question', async () => {
  const submitted = vi.fn();
  const questions = [
    { id: 'colors', question: 'Which colors?', options: options('Red', 'Green', 'Blue'), multiSelect: true },
    { id: 'name', question: 'Which name?', options: [] },
    { id: 'store', question: 'Which store?', options: options('SQLite', 'Postgres') },
  ];
  await mount(QuestionInput, { questions, onSubmit: submitted });

  await click('Red');
  await click('Blue');
  await click('Next');
  await write('apack');
  await click('Next');
  await click('SQLite');

  await click('Back');
  expect(words().value).toBe('apack');
  await click('Back');
  expect(chosen()).toEqual(['Red', 'Blue']);
  expect(words().value, 'what was written for another question is not shown for this one').toBe('');

  await click('Red');
  await click('Next');
  await click('Next');
  expect(chosen()).toEqual(['SQLite']);
  expect(submitted).not.toHaveBeenCalled();
  await click('Submit');
  expect(submitted.mock.calls).toEqual([
    [{ answers: { colors: { selected: ['Blue'] }, name: { selected: [], words: 'apack' }, store: { selected: ['SQLite'] } } }],
  ]);
});

it('is answered by its one option at once when it is the only question, and takes no words where it is told not to', async () => {
  const submitted = vi.fn();
  await mount(QuestionInput, {
    questions: [{ id: 'allow', question: 'Allow it?', options: options('Allow', 'Cancel this'), allowCustom: false }],
    onSubmit: submitted,
  });
  expect(document.querySelector('textarea')).toBeNull();

  await click('Allow');

  expect(submitted.mock.calls).toEqual([[{ answers: { allow: { selected: ['Allow'] } } }]]);
});

it("takes an option with words of the user's own beside it, whichever comes first, once they say it is all", async () => {
  const submitted = vi.fn();
  await mount(QuestionInput, {
    questions: [{ id: 'store', question: 'Which store?', options: options('SQLite', 'Postgres') }],
    onSubmit: submitted,
  });

  await write(' with pgvector ');
  await click('Postgres');
  expect(submitted, 'what was written is not sent before the user is done').not.toHaveBeenCalled();
  expect(chosen()).toEqual(['Postgres']);
  await click('Submit');

  expect(submitted.mock.calls).toEqual([[{ answers: { store: { selected: ['Postgres'], words: 'with pgvector' } } }]]);
});

it('tells two questions in the same words apart by what each is about, and answers each', async () => {
  const submitted = vi.fn();
  const library = { question: 'Which library?', options: options('React', 'Express') };
  await mount(QuestionInput, {
    questions: [
      { id: 'fe', header: 'Frontend', ...library },
      { id: 'be', header: 'Backend', ...library },
    ],
    onSubmit: submitted,
  });
  const about = () => document.querySelector('[role="group"]')!.getAttribute('aria-label');

  expect([about(), document.body.textContent]).toEqual(['Frontend: Which library?', expect.stringContaining('Frontend')]);
  await click('React');
  await click('Next');
  expect([about(), document.body.textContent]).toEqual(['Backend: Which library?', expect.stringContaining('Backend')]);
  await click('Express');
  await click('Submit');

  expect(submitted.mock.calls).toEqual([[{ answers: { fe: { selected: ['React'] }, be: { selected: ['Express'] } } }]]);
});
