import { effectScope, nextTick, ref } from 'vue';
import { describe, expect, it } from 'vitest';
import { bindModelText, setModelText } from '../../src/monaco/text.ts';
import { FakeModel } from '../_support/monaco.ts';

const modelOf = (text: string) => new FakeModel(text, 'plaintext', 'inmemory://model/1');

describe('setModelText', () => {
  it.each([
    ['a line in the middle', 'one\ntwo\nthree', 'one\n2\nthree', '2'],
    ['more at the end', 'one', 'one\ntwo', '\ntwo'],
    ['less at the start', 'one\ntwo', 'two', ''],
    ['the same letters again', 'aaa', 'aaaa', 'a'],
    ['everything', 'one', '', ''],
  ])('changes only what differs: %s', (_what, before, after, put) => {
    const model = modelOf(before);
    setModelText(model as never, after);
    expect(model.getValue()).toBe(after);
    expect(model.edits).toEqual([put]);
  });

  it('edits nothing when the text is the same but for its line ends', () => {
    const model = modelOf('one\ntwo');
    setModelText(model as never, 'one\r\ntwo');
    expect(model.edits).toEqual([]);
  });

  it('takes an emoji whole, though another shares half of it', () => {
    const [grin, smile] = ['😀', '😃'];
    expect(grin[0]).toBe(smile[0]);
    const model = modelOf(`a${grin}b`);
    setModelText(model as never, `a${smile}b`);
    expect(model.edits).toEqual([smile]);

    // Two that end in the same half
    const [one, other] = ['😀', '🨀'];
    expect(one[1]).toBe(other[1]);
    const next = modelOf(`a${one}b`);
    setModelText(next as never, `a${other}b`);
    expect(next.edits).toEqual([other]);
  });
});

describe('bindModelText', () => {
  function bound(text: string) {
    const model = modelOf(text);
    const value = ref(text);
    const typed: string[] = [];
    const scope = effectScope();
    scope.run(() =>
      bindModelText(
        model as never,
        () => value.value,
        (next) => typed.push(next),
      ),
    );
    return { model, value, typed, scope };
  }

  it('tells what is typed, and nothing of what it was given', async () => {
    const { model, value, typed } = bound('one');
    model.type('!');
    expect(typed).toEqual(['one!']);

    value.value = 'two';
    await nextTick();
    expect(model.getValue()).toBe('two');
    expect(typed).toEqual(['one!']);
  });

  it('leaves the text alone when what was typed comes back, and takes what came back changed', async () => {
    const model = modelOf('');
    const value = ref('');
    const limit = (text: string) => text.slice(0, 3);
    effectScope().run(() =>
      bindModelText(
        model as never,
        () => value.value,
        (text) => (value.value = limit(text)),
      ),
    );
    model.type('a');
    model.type('b');
    await nextTick();
    expect(model.edits).toEqual(['a', 'b']);

    model.type('cd');
    await nextTick();
    expect(model.getValue()).toBe('abc');
  });

  it('tells of an undo as of any other change', () => {
    const { model, typed } = bound('one');
    model.type('!');
    model.undo();
    expect(typed).toEqual(['one!', 'one']);
  });

  it('ends with its scope', async () => {
    const { model, value, scope } = bound('one');
    scope.stop();
    value.value = 'two';
    await nextTick();
    expect(model.getValue()).toBe('one');
  });
});
