// Typing that saves itself, while others write in the same text.
import { effectScope, shallowRef, type EffectScope } from 'vue';
import { mergeText } from '@apackdev/sdk/utils/pure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavedText, StoredText } from '#features/pages/fe/saved-text.ts';

/** What the windows keep, the only thing that one has of the one before it */
const disk = new Map<string, string>();
const kept = () => [...disk.keys()].map((name) => name.replace(/^.*:text:/, ''));
/** Where the texts of the window that is open are shown */
const scopes: EffectScope[] = [];
let unbind = () => {};
function closeWindow() {
  for (const scope of scopes.splice(0)) scope.stop();
  unbind();
}
let texts: typeof import('#features/pages/fe/saved-text.ts');
async function openWindow() {
  closeWindow();
  vi.resetModules();
  const { fakeDrafts, startFeTestRuntime } = await import('@apackdev/sdk/testing/fe');
  unbind = startFeTestRuntime({ drafts: fakeDrafts(disk) });
  texts = await import('#features/pages/fe/saved-text.ts');
}

beforeEach(async () => {
  disk.clear();
  await openWindow();
  vi.useFakeTimers();
});
afterEach(() => {
  closeWindow();
  vi.useRealTimers();
});

/** Everything on its way arrives, and nothing is typed any more */
const settle = () => vi.advanceTimersByTimeAsync(10_000);
/** What was typed is saved, and answered */
const pause = () => vi.advanceTimersByTimeAsync(400);

let count = 0;

type Answer = Awaited<ReturnType<StoredText['save']>>;
const CUT_OFF: Answer = { ok: false, failure: { kind: 'disconnected', message: 'Cut off' } };

/** What is said on a line arrives a while after it was said, and after what was said before it, as the spec moves the clock */
function openLine() {
  let last = 0;
  return (delay: number, arrive: () => void) => {
    last = Math.max(last, Date.now() + delay);
    setTimeout(arrive, last - Date.now());
  };
}

/** A page's text in the database, and the windows that show it. A window hears of what is stored before it is answered */
function stored(text: string) {
  const page = `page-${count++}`;
  const store = { text, saves: 0, isCutOff: false, isDeaf: false };
  const windows: { view: { value: string }; tell: ReturnType<typeof openLine> }[] = [];

  const store$ = {
    ...store,
    /** Stores a text as something other than these windows would */
    write(next: string) {
      store.text = next;
      for (const { view, tell } of windows) tell(5, () => (view.value = next));
    },
    /** A window with the page open */
    open(delay = () => 5): SavedText & { close(): void } {
      const window = { view: shallowRef(store.text), tell: openLine() };
      windows.push(window);
      const ask = openLine();
      const save: StoredText['save'] = (next, base) => {
        const { promise, resolve: answer } = Promise.withResolvers<Answer>();
        ask(delay(), () => {
          if (store.isCutOff && !store.isDeaf) return answer(CUT_OFF);
          store.saves++;
          const merged = mergeText(base, store.text, next);
          if (merged !== undefined) store$.write(merged);
          const said: Answer =
            merged === undefined
              ? { ok: false, failure: { kind: 'changed', message: 'Changed in another window', text: store.text } }
              : { ok: true, value: { text: merged } };
          window.tell(delay(), () => answer(store.isCutOff ? CUT_OFF : said));
        });
        return promise;
      };
      const scope = effectScope();
      scopes.push(scope);
      const typed = scope.run(() =>
        texts.useSavedText(() => ({ name: `${page}/${windows.indexOf(window)}`, text: window.view.value, save })),
      )!;
      return Object.defineProperties({ close: () => scope.stop() }, Object.getOwnPropertyDescriptors(typed)) as SavedText & {
        close(): void;
      };
    },
    get text() {
      return store.text;
    },
    get saves() {
      return store.saves;
    },
    /** Nothing gets through any more, or only what is sent, never the answer */
    cutOff(how: 'both ways' | 'answers') {
      store.isCutOff = true;
      store.isDeaf = how === 'answers';
    },
    reconnect() {
      store.isCutOff = store.isDeaf = false;
    },
    /** The app ends and starts again: what is on its way arrives nowhere, and the page is open as it was */
    async restart(): Promise<SavedText> {
      await openWindow();
      vi.clearAllTimers();
      windows.splice(0);
      return store$.open();
    },
  };
  return store$;
}

describe('a text typed in one window', () => {
  it('is saved once the typing pauses, and what is typed meanwhile after it', async () => {
    const page = stored('');
    const window = page.open();
    for (const text of ['o', 'on', 'one']) window.text = text;
    expect(window.isSaved).toBe(false);
    await vi.advanceTimersByTimeAsync(152);
    window.text = 'one two';
    expect(page.saves).toBe(0);
    await pause();
    expect([page.text, page.saves, window.text, window.isSaved]).toEqual(['one two', 2, 'one two', true]);
  });

  it('is saved at once when its page is left, and when the window goes', async () => {
    const page = stored('');
    const window = page.open();
    window.text = 'left';
    window.close();
    await vi.advanceTimersByTimeAsync(5);
    expect(page.text).toBe('left');

    const next = page.open();
    next.text = 'closed';
    globalThis.window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(5);
    expect(page.text).toBe('closed');
  });

  it('is not saved when it is what is stored', async () => {
    const page = stored('one');
    const window = page.open();
    window.text = 'one!';
    window.text = 'one';
    await settle();
    expect([page.saves, window.isSaved]).toEqual([0, true]);
  });

  it('goes to the page it was typed in, when another one is opened', async () => {
    const saved: string[] = [];
    const open = shallowRef('a');
    const scope = effectScope();
    scopes.push(scope);
    const typed = scope.run(() =>
      texts.useSavedText(() => {
        const name = open.value;
        return {
          name: `${name}-${count}`,
          text: `text of ${name}`,
          save: async (text) => {
            saved.push(`${name}: ${text}`);
            return { ok: true, value: { text } };
          },
        };
      }),
    )!;
    typed.text = 'typed in a';
    open.value = 'b';
    expect(typed.text).toBe('text of b');
    typed.text = 'typed in b';
    await settle();
    expect(saved).toEqual(['a: typed in a', 'b: typed in b']);
  });
});

describe('a text two windows show', () => {
  it('is the same in both, and holds what each typed', async () => {
    const page = stored('one\n\ntwo');
    const [a, b] = [page.open(), page.open()];
    a.text = 'one A\n\ntwo';
    await pause();
    expect(b.text).toBe('one A\n\ntwo');

    a.text = 'one AA\n\ntwo';
    b.text = 'one A\n\ntwo B';
    await settle();
    expect([page.text, a.text, b.text]).toEqual(Array(3).fill('one AA\n\ntwo B'));
    expect([a.isSaved, b.isSaved]).toEqual([true, true]);
  });

  it('asks the later one when both typed in the same line, and neither text is gone until then', async () => {
    const page = stored('one');
    const [a, b] = [page.open(), page.open()];
    a.text = 'one from a';
    await vi.advanceTimersByTimeAsync(1);
    b.text = 'one from b';
    await settle();
    expect([page.text, a.text, a.failure]).toEqual(['one from a', 'one from a', undefined]);
    expect([b.text, b.theirs, b.isSaved, b.failure?.message]).toEqual(['one from b', 'one from a', false, 'Changed in another window']);

    b.text = 'one from b, and more';
    a.text = 'one from a, and more';
    await settle();
    expect([page.text, b.theirs], 'nothing is saved over it meanwhile').toEqual(['one from a, and more', 'one from a, and more']);
    b.save();
    await settle();
    expect([page.text, a.text, b.text, b.theirs]).toEqual([...Array(3).fill('one from b, and more'), undefined]);
  });

  it('takes the other text when the user says so', async () => {
    const page = stored('one');
    const window = page.open();
    window.text = 'mine';
    page.write('theirs');
    await settle();
    expect(window.theirs).toBe('theirs');
    window.drop();
    expect([window.text, window.theirs, window.isSaved]).toEqual(['theirs', undefined, true]);
    window.text = 'theirs, and mine';
    await settle();
    expect(page.text).toBe('theirs, and mine');
  });

  it('ends the same in both, with every word that was typed, whatever the order things arrive in', async () => {
    let [quiet, odds] = [0, 0];
    for (let seed = 1; seed <= 150; seed++) {
      let state = seed;
      const next = (limit: number) => (state = (state * 48271) % 2147483647) % limit;
      const page = stored(Array.from({ length: 6 }, (_, line) => `line ${line}`).join('\n'));
      const windows = [page.open(() => next(120)), page.open(() => next(120))];
      const words: string[] = [];
      for (let step = 0; step < 12; step++) {
        const window = windows[next(2)];
        const lines = window.text.split('\n');
        const word = `w${step}.`;
        const line = next(lines.length);
        if (next(3) === 0) lines.splice(line, 0, word);
        else lines[line] += ` ${word}`;
        words.push(word);
        window.text = lines.join('\n');
        await vi.advanceTimersByTimeAsync(next(400));
      }
      await settle();
      const isAtOdds = windows.some(({ theirs }) => theirs !== undefined);
      for (const window of windows) {
        if (window.theirs !== undefined) (next(2) ? window.save : window.drop)();
        await settle();
      }
      expect([windows[0].text, windows[1].text, windows.map(({ isSaved }) => isSaved)]).toEqual([page.text, page.text, [true, true]]);
      if (isAtOdds) odds++;
      else {
        quiet++;
        for (const word of words) expect(page.text.split(word)).toHaveLength(2);
      }
    }
    expect(quiet).toBeGreaterThan(20);
    expect(odds).toBeGreaterThan(20);
  });
});

describe('a text that could not be saved', () => {
  it('is saved once the window is connected again, though its page was closed', async () => {
    const page = stored('');
    const window = page.open();
    page.cutOff('both ways');
    window.text = 'typed';
    await pause();
    expect([window.isSaved, window.failure?.kind, window.theirs]).toEqual([false, 'disconnected', undefined]);
    window.close();
    page.reconnect();
    await settle();
    expect(page.text).toBe('typed');
  });

  it('is not at odds with itself when only the answer was lost', async () => {
    const page = stored('one');
    const window = page.open();
    page.cutOff('answers');
    window.text = 'one two';
    await pause();
    window.text = 'one two three';
    await vi.advanceTimersByTimeAsync(100);
    page.reconnect();
    await settle();
    expect([page.text, window.text, window.theirs, window.isSaved]).toEqual(['one two three', 'one two three', undefined, true]);
  });

  it('is at odds with what a file holds that nobody follows, and saved over it when the user says so', async () => {
    const file = { text: 'one' };
    const name = `file-${count++}`;
    const save: StoredText['save'] = async (next, base) => {
      if (base !== file.text) return { ok: false, failure: { kind: 'changed', message: 'Changed by another program', text: file.text } };
      file.text = next;
      return { ok: true, value: { text: next } };
    };
    const scope = effectScope();
    scopes.push(scope);
    const typed = scope.run(() => texts.useSavedText(() => ({ name, text: 'one', save })))!;
    typed.text = 'one two';
    await pause();
    expect([file.text, typed.isSaved]).toEqual(['one two', true]);

    file.text = 'theirs';
    typed.text = 'one two three';
    await pause();
    expect([file.text, typed.theirs]).toEqual(['theirs', 'theirs']);
    typed.save();
    await pause();
    expect([file.text, typed.theirs, typed.isSaved]).toEqual(['one two three', undefined, true]);
  });

  it('is there when its page is opened again', async () => {
    const page = stored('one');
    const name = `kept-${count}`;
    let answer: Answer = { ok: false, failure: { kind: 'not-found', message: 'It was deleted' } };
    const open = () => {
      const scope = effectScope();
      scopes.push(scope);
      return { scope, typed: scope.run(() => texts.useSavedText(() => ({ name, text: page.text, save: async () => answer })))! };
    };
    const first = open();
    first.typed.text = 'typed';
    await pause();
    expect(first.typed.failure?.message).toBe('It was deleted');
    first.scope.stop();

    const { typed } = open();
    expect([typed.text, typed.isSaved]).toEqual(['typed', false]);
    answer = { ok: true, value: { text: 'typed' } };
    typed.save();
    await pause();
    expect([typed.isSaved, typed.failure]).toEqual([true, undefined]);
  });
});

describe('a text that was waiting as the app ended', () => {
  it('is there again, and is saved then', async () => {
    const page = stored('one');
    page.open().text = 'one two';

    const window = await page.restart();
    expect([page.text, window.text, window.isSaved]).toEqual(['one', 'one two', false]);
    await pause();
    expect([page.text, window.isSaved, kept()]).toEqual(['one two', true, []]);
  });

  it('is not at odds with itself when it was stored and nobody was told', async () => {
    const page = stored('one');
    const before = page.open();
    before.text = 'one two';
    await vi.advanceTimersByTimeAsync(157);
    expect([page.text, before.isSaved]).toEqual(['one two', false]);
    before.text = 'one two three';

    const window = await page.restart();
    expect(window.text).toBe('one two three');
    await settle();
    expect([page.text, window.theirs, window.isSaved, kept()]).toEqual(['one two three', undefined, true, []]);
  });

  it('holds what others wrote elsewhere in it since', async () => {
    const page = stored('one\n\ntwo');
    page.open().text = 'one, typed\n\ntwo';
    page.write('one\n\ntwo, theirs');

    const window = await page.restart();
    await settle();
    expect([page.text, window.text]).toEqual(Array(2).fill('one, typed\n\ntwo, theirs'));
  });

  it('is asked about again when others changed the same line', async () => {
    const page = stored('one');
    const before = page.open();
    before.text = 'mine';
    page.write('theirs');
    await settle();
    expect(before.theirs).toBe('theirs');

    const window = await page.restart();
    expect(window.text).toBe('mine');
    await settle();
    expect([page.text, window.text, window.theirs]).toEqual(['theirs', 'mine', 'theirs']);
    window.drop();
    expect([window.text, kept()]).toEqual(['theirs', []]);
  });

  it('goes with its file, whether that is shown or not', async () => {
    const page = stored('one');
    page.open().text = 'one two';
    const [whose, which] = kept()[0].split('/');
    await page.restart();
    await openWindow();

    texts.renameTexts(whose, 'another');
    expect(kept()).toEqual([`another/${which}`]);
    texts.dropTexts('another');
    expect(kept()).toEqual([]);
  });

  it('is not kept once its file is gone, however the save on its way ends', async () => {
    const page = stored('one');
    const window = page.open();
    window.text = 'one two';
    await vi.advanceTimersByTimeAsync(151);
    expect(kept()).toHaveLength(1);
    texts.dropTexts(kept()[0].split('/')[0]);
    page.cutOff('both ways');
    await pause();
    expect(kept()).toEqual([]);
  });
});

describe('the texts of a file that gets another name', () => {
  /** Files on a disk, and one of them that is open. A save is answered when the spec says */
  function openFile() {
    const folder = `folder-${count++}`;
    const disk = new Map([[`${folder}/a.md`, 'one']]);
    const file = shallowRef(`${folder}/a.md`);
    const waiting: (() => void)[] = [];
    const scope = effectScope();
    scopes.push(scope);
    const typed = scope.run(() =>
      texts.useSavedText(() => {
        const at = file.value;
        return {
          name: `${at}/text`,
          text: 'one',
          save: async (text) => {
            const { promise, resolve } = Promise.withResolvers<void>();
            waiting.push(resolve);
            await promise;
            if (!disk.has(at)) return { ok: false, failure: { kind: 'not-found', message: 'It is no longer there' } };
            disk.set(at, text);
            return { ok: true, value: { text } };
          },
        };
      }),
    )!;
    return {
      folder,
      disk,
      typed,
      close: () => scope.stop(),
      /** Lets every save that was asked for go on */
      async answer() {
        for (const go of waiting.splice(0)) go();
        await vi.advanceTimersByTimeAsync(0);
      },
      /** What the disk does, and what the window does once it is answered */
      renameOnDisk(name: string) {
        disk.set(`${folder}/${name}`, disk.get(file.value)!);
        disk.delete(file.value);
      },
      follow(name: string) {
        texts.renameTexts(file.value, `${folder}/${name}`);
        file.value = `${folder}/${name}`;
      },
    };
  }

  it('are stored before it, with what was typed while that went on', async () => {
    const { answer, disk, folder, typed } = openFile();
    typed.text = 'one two';
    let isStored: boolean | undefined;
    void texts.saveTexts(folder).then((stored) => (isStored = stored));
    typed.text = 'one two three';
    await answer();
    expect([disk.get(`${folder}/a.md`), isStored], 'the second one is on its way').toEqual(['one two', undefined]);
    await answer();
    expect([disk.get(`${folder}/a.md`), isStored]).toEqual(['one two three', true]);
    expect(await texts.saveTexts(folder), 'when nothing waits').toBe(true);
  });

  it('say so when they can’t be stored', async () => {
    const { answer, disk, folder, typed } = openFile();
    typed.text = 'one two';
    disk.clear();
    const stored = texts.saveTexts(`${folder}/a.md`);
    await answer();
    expect(await stored).toBe(false);
    expect(await texts.saveTexts(`${folder}/a`), 'another file’s').toBe(true);
  });

  it('go on under the new name, and what was typed meanwhile is stored there', async () => {
    const { answer, disk, folder, follow, renameOnDisk, typed } = openFile();
    renameOnDisk('b.md');
    typed.text = 'one two';
    await pause();
    await answer();
    expect([typed.text, typed.failure?.message]).toEqual(['one two', 'It is no longer there']);
    follow('b.md');
    expect(typed.text, 'nothing typed is gone').toBe('one two');
    await pause();
    await answer();
    expect([...disk]).toEqual([[`${folder}/b.md`, 'one two']]);
    expect([typed.isSaved, typed.failure]).toEqual([true, undefined]);
  });

  it('are let go of with it, so another file of its name starts as it is', async () => {
    const { answer, close, disk, folder, typed } = openFile();
    typed.text = 'one two';
    disk.clear();
    close();
    await answer();
    texts.dropTexts(folder);
    const scope = effectScope();
    scopes.push(scope);
    const save: StoredText['save'] = async (text) => ({ ok: true, value: { text } });
    const next = scope.run(() => texts.useSavedText(() => ({ name: `${folder}/a.md/text`, text: 'new', save })))!;
    expect([next.text, next.isSaved]).toEqual(['new', true]);
  });
});
