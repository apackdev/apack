// Units of writes: all of one is kept or nothing, what waits for it hears which, and a write outside of one is refused
// where whoever runs the code asks for units.
import { createEarsEngine, EarsError } from '@elmdb/ears';
import { openDatabase } from '@elmdb/ears/database';
import { describe, expect, it, vi } from 'vitest';
import {
  _assertNoUnit,
  _bindEars,
  _registerWritingWork,
  afterCommit,
  savepoint,
  WriteAfterEndError,
  WriteInsideUnitError,
  WriteOutsideUnitError,
  WROTE_AFTER_ITS_END,
  WROTE_INSIDE_A_STEP,
  WROTE_OUTSIDE_A_STEP,
  type AppEars,
  type EARS,
} from '../../src/ears/index.ts';
import { _openTestDatabase } from '../../src/testing/index.ts';

const open = (unitsOnly = false) =>
  _openTestDatabase({
    entityTypes: ['Note'],
    relationKinds: ['links'],
    rowRules: { Note: { fields: { title: { type: 'string' } } } },
    unitsOnly,
  });
const note = (ears: AppEars, title: string) => ears.create('Note', { title });
const titleOf = (ears: AppEars, id: EARS.EntityId) => ears.getField(id, 'title');

describe('a write outside a unit', () => {
  it('is refused by name, whichever it is, where units are asked for', () => {
    const { ears } = open(true);
    const [id, other] = ears.transact(() => [note(ears, 'a'), note(ears, 'b')] as const);
    const writes: Record<string, () => unknown> = {
      create: () => note(ears, 'c'),
      upsert: () => ears.upsert('Note', { id, title: 'c' }),
      update: () => ears.update(id, { title: 'c' }),
      trash: () => ears.trash(id),
      restore: () => ears.restore(id),
      destroy: () => ears.destroy(id),
      link: () => ears.link(id, 'links', other),
      unlink: () => ears.unlink(id, 'links', other),
      unlinkAll: () => ears.unlinkAll(id),
    };
    for (const [name, write] of Object.entries(writes)) {
      expect(write, name).toThrow(WriteOutsideUnitError);
      expect(write, name).toThrow(`${WROTE_OUTSIDE_A_STEP}: Cannot call ${name}()`);
    }
    expect(
      ears.query
        .of('Note')
        .all(['title'])
        .map(({ title }) => title),
    ).toEqual(['a', 'b']);
  });

  it('is refused again once a unit ended, by its end or by an error', () => {
    const { ears } = open(true);
    const id = ears.transact(() => note(ears, 'a'));
    expect(() =>
      ears.transact(() => {
        ears.update(id, { title: 'undone' });
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(titleOf(ears, id)).toBe('a');
    expect(() => ears.update(id, { title: 'bare' })).toThrow(WriteOutsideUnitError);
  });

  it('is refused while what writes is known to need one, and as the runtime is told', () => {
    const { ears } = open();
    let isStep = true;
    const forget = _registerWritingWork(() => (isStep ? { needsUnits: true, isOver: false } : undefined));
    try {
      expect(() => note(ears, 'a')).toThrow(WriteOutsideUnitError);
      isStep = false;
      note(ears, 'a');
    } finally {
      forget();
    }
    expect(ears.requireUnits(true)).toBe(false);
    expect(() => note(ears, 'b')).toThrow(WriteOutsideUnitError);
    expect(ears.requireUnits(false)).toBe(true);
    note(ears, 'b');
  });
});

describe('a write by what is over', () => {
  it('is refused in a unit too, which keeps nothing, and nobody else’s is', () => {
    const { ears } = open();
    const id = note(ears, 'a');
    let isOver = false;
    const forget = _registerWritingWork(() => ({ needsUnits: false, isOver }));
    try {
      ears.update(id, { title: 'b' });
      isOver = true;
      expect(() => ears.update(id, { title: 'c' })).toThrow(WriteAfterEndError);
      expect(() => ears.transact(() => ears.update(id, { title: 'c' }))).toThrow(`${WROTE_AFTER_ITS_END}: Cannot call update()`);
      isOver = false;
      expect(() =>
        ears.transact(() => {
          ears.update(id, { title: 'c' });
          isOver = true;
          ears.trash(id);
        }),
      ).toThrow(WriteAfterEndError);
    } finally {
      forget();
    }
    expect(titleOf(ears, id)).toBe('b');
    ears.update(id, { title: 'c' });
    expect(titleOf(ears, id)).toBe('c');
  });
});

describe('a write that is no part of a unit', () => {
  it('is refused by name inside of one, however deep, and not once that is over', () => {
    const { ears } = open();
    const write = () => ears.assertNoUnit('log');
    write();
    ears.transact(() => {
      expect(write).toThrow(WriteInsideUnitError);
      expect(write).toThrow(`${WROTE_INSIDE_A_STEP}: Cannot call log()`);
      expect(() => ears.transact(write)).toThrow(WriteInsideUnitError);
      expect(write).toThrow(WriteInsideUnitError);
    });
    expect(() =>
      ears.transact(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    write();
  });

  it('goes by the data that is bound, as what waits for a commit does, and with none there is no unit', () => {
    const { ears } = open();
    const write = () => _assertNoUnit('log');
    const before = _bindEars(undefined);
    try {
      ears.transact(write);
      _bindEars(ears);
      expect(() => ears.transact(write)).toThrow(WriteInsideUnitError);
      let said = false;
      ears.transact(() =>
        afterCommit(() => {
          write();
          said = true;
        }),
      );
      expect(said).toBe(true);
    } finally {
      _bindEars(before);
    }
  });
});

describe('a unit', () => {
  it('reads what it wrote, and is undone as a whole', () => {
    const { ears } = open();
    expect(() =>
      ears.transact(() => {
        note(ears, 'a');
        ears.transact(() => note(ears, 'b'));
        expect(ears.query.of('Note').count()).toBe(2);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(ears.query.of('Note').count()).toBe(0);
  });

  it('says the number of its commit, and none when it wrote nothing', () => {
    const { ears } = open();
    const { value, sequence } = ears.commit(() => note(ears, 'a'));
    expect(sequence).toBe(ears.lastCommit());
    expect(ears.commit(() => titleOf(ears, value))).toEqual({ value: 'a', sequence: null });
  });

  it('passes on what a hook before the commit threw, and keeps nothing', () => {
    const { ears, engine } = open();
    class Refused extends Error {}
    engine.beforeCommit(null, () => {
      throw new Refused('not this');
    });
    expect(() => note(ears, 'a')).toThrow(Refused);
    expect(() => ears.transact(() => note(ears, 'a'))).toThrow(Refused);
    expect(ears.query.of('Note').count()).toBe(0);
    ears.transact(() => note(ears, 'a'), { runBeforeCommit: false });
    expect(ears.query.of('Note').count()).toBe(1);
    // The outermost unit commits, so another can't say what runs before that
    const inside = () => ears.transact(() => ears.transact(() => note(ears, 'b'), { runBeforeCommit: false }));
    expect(inside).toThrow(expect.objectContaining({ code: 'INVALID_ARGUMENT' }));
    expect(ears.query.of('Note').count()).toBe(1);
  });
});

describe('what waits for a commit', () => {
  it('runs in order once the outermost unit is kept, at once outside of one, and one that throws stops no other', () => {
    const { ears } = open();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const heard: string[] = [];
    const say = (what: string) => () => void heard.push(what);
    try {
      ears.afterCommit(say('at once'));
      ears.transact(() => {
        ears.afterCommit(say('first'));
        ears.transact(() => {
          ears.afterCommit(() => {
            throw new Error('boom');
          });
          ears.afterCommit(say('inner'));
        });
        note(ears, 'a');
        expect(heard).toEqual(['at once']);
      });
      expect(heard).toEqual(['at once', 'first', 'inner']);
      expect(errors).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });

  it('is told of a unit that was undone, the last first, and the error stays that of the unit', () => {
    const { ears } = open();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const heard: string[] = [];
    try {
      expect(() =>
        ears.transact(() => {
          for (const name of ['a', 'b', 'c']) {
            ears.afterCommit(
              () => heard.push(`kept ${name}`),
              () => {
                heard.push(name);
                if (name === 'b') throw new Error('in the callback');
              },
            );
          }
          throw new Error('in the unit');
        }),
      ).toThrow('in the unit');
      expect(heard).toEqual(['c', 'b', 'a']);
    } finally {
      errors.mockRestore();
    }
  });
});

describe('savepoint', () => {
  it('undoes its own writes alone, however deep, and what waited in it', () => {
    const { ears } = open();
    const before = _bindEars(ears);
    try {
      const heard: string[] = [];
      const id = ears.transact(() => {
        const made = note(ears, 'outer');
        afterCommit(() => heard.push('outer'));
        savepoint(() => {
          ears.update(made, { title: 'kept' });
          afterCommit(() => heard.push('kept'));
          expect(() =>
            savepoint(() => {
              ears.update(made, { title: 'undone' });
              afterCommit(() => heard.push('undone'));
              throw new Error('boom');
            }),
          ).toThrow('boom');
        });
        expect(heard).toEqual([]);
        return made;
      });
      expect([titleOf(ears, id), heard]).toEqual(['kept', ['outer', 'kept']]);
    } finally {
      _bindEars(before);
    }
  });

  it('needs a unit around it, whether or not a write does: none is left once it commits', () => {
    const { ears } = open();
    expect(() => ears.savepoint(() => 1)).toThrow(WriteOutsideUnitError);
    let late: unknown;
    ears.transact(() => {
      note(ears, 'a');
      ears.afterCommit(() => {
        try {
          ears.savepoint(() => 1);
        } catch (error) {
          late = error;
        }
      });
    });
    expect(late).toBeInstanceOf(WriteOutsideUnitError);
  });
});

it('tells which rows some code changed: those it wrote, and both ends of a link it made or removed', () => {
  const { ears } = open();
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((title) => note(ears, title)) as [
    EARS.EntityId,
    EARS.EntityId,
    EARS.EntityId,
    EARS.EntityId,
  ];
  let made: EARS.EntityId | undefined;
  expect([...ears.changedBy(() => void (made = note(ears, 'e')))]).toEqual([made]);
  const inner: string[] = [];
  const outer = ears.changedBy(() => {
    ears.link(a, 'links', b);
    inner.push(...ears.changedBy(() => ears.update(c, { title: 'x' })));
    ears.query.of('Note').all();
    ears.update(d, {});
  });
  expect([[...outer].sort(), inner]).toEqual([[a, b, c].sort(), [c]]);
  expect([...ears.changedBy(() => ears.unlinkAll(a))].sort()).toEqual([a, b].sort());
  ears.link(c, 'links', d);
  expect([...ears.changedBy(() => ears.destroy(d))].sort()).toEqual([c, d].sort());
});

describe('once another process has replaced the data, until the app takes that over', () => {
  function replacedElsewhere() {
    const { engine, ears } = open(true);
    const id = ears.transact(() => note(ears, 'from before'));
    const elsewhere = createEarsEngine({ database: openDatabase({ path: engine.admin.path }) });
    elsewhere.admin.clear();
    elsewhere.admin.close();
    return { ears, id, takeOver: () => engine.admin.adoptReplacement(engine.admin.replacedElsewhere()!) };
  }
  const notes = (ears: AppEars) => ears.query.of('Note').count();
  const replaced = expect.objectContaining({ code: 'DATA_REPLACED' });

  it('a unit is refused, and what has to run only reads, in whatever units it opens itself', () => {
    const { ears, id, takeOver } = replacedElsewhere();
    const committed = vi.fn();
    expect(() => ears.transact(() => 'a unit')).toThrow(replaced);
    const read = ears.transactOrRead(() => {
      ears.afterCommit(committed);
      expect(committed).not.toHaveBeenCalled();
      return [ears.get(id), ears.transact(() => ears.transactOrRead(() => notes(ears)))];
    });
    expect(read).toEqual([null, 0]);
    expect(committed, 'what waits for its end is told').toHaveBeenCalledOnce();

    takeOver();
    ears.transactOrRead(() => note(ears, 'after'));
    expect(notes(ears)).toBe(1);
  });

  it('each write of it is refused by name, in a unit of its own too, and nothing is there after', () => {
    const { ears, takeOver } = replacedElsewhere();
    const refusals = ears.transactOrRead(() =>
      [() => note(ears, 'late'), () => ears.transact(() => note(ears, 'late'))].map((write) => {
        try {
          return write();
        } catch (error) {
          return error;
        }
      }),
    );
    expect(refusals).toEqual([replaced, replaced]);
    expect(refusals[0]).toMatchObject({ message: expect.stringContaining('create()') });
    takeOver();
    expect(notes(ears)).toBe(0);
  });

  it('it runs once, whatever it throws', () => {
    const { ears } = replacedElsewhere();
    const failing = vi.fn(() => {
      throw new Error('its own');
    });
    const writing = vi.fn(() => note(ears, 'late'));
    expect(() => ears.transactOrRead(failing)).toThrow('its own');
    expect(() => ears.transactOrRead(writing)).toThrow(replaced);
    expect([failing, writing].map((run) => run.mock.calls.length)).toEqual([1, 1]);
  });

  it('nothing else has it only read: not what it fails with itself, nor a unit that can’t be opened for another reason', () => {
    const { engine, ears } = open(true);
    const failing = vi.fn(() => {
      throw new EarsError('DATA_REPLACED', 'of another database');
    });
    expect(() => ears.transactOrRead(failing)).toThrow('of another database');
    expect(failing).toHaveBeenCalledOnce();

    const run = vi.fn();
    const opening = vi.spyOn(engine, 'transactWithReceipt').mockImplementationOnce(() => {
      throw new EarsError('IO', 'the disk is gone');
    });
    expect(() => ears.transactOrRead(run)).toThrow('the disk is gone');
    expect(run).not.toHaveBeenCalled();
    opening.mockRestore();
  });
});
