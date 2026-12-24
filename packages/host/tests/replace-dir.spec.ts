/**
 * `replaceDir` is the one swap that placing a pack, building one and building a package share. Asked here directly,
 * because where a caller stages beside its destination, the one decision this module makes of its own can't be seen.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { recoverReplacedDir, replaceDir, stagingDirName } from '../src/replace-dir.ts';

/** The shape every build caller has: a staging directory off in a place the caller has arranged to be ignored */
function tree(): { root: string; staged: string; dest: string; stagingParent: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'replace-dir-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
  const stagingParent = path.join(root, '.temp');
  const staged = path.join(stagingParent, 'build');
  const dest = path.join(root, 'dist');
  fs.mkdirSync(staged, { recursive: true });
  fs.writeFileSync(path.join(staged, 'new.js'), 'new');
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'old.js'), 'old');
  return { root, staged, dest, stagingParent };
}

const entries = (dir: string) => fs.readdirSync(dir).sort();

describe('replaceDir', () => {
  it('puts the staged tree at the destination and takes the previous one with it', () => {
    const { staged, dest } = tree();
    replaceDir(staged, dest);
    expect(entries(dest)).toEqual(['new.js']);
    expect(fs.existsSync(staged)).toBe(false);
  });

  it('writes into a destination that was not there', () => {
    const { staged, dest } = tree();
    fs.rmSync(dest, { recursive: true });
    replaceDir(staged, dest);
    expect(entries(dest)).toEqual(['new.js']);
  });

  /**
   * The window this closes is two renames long, which is too short to sample from outside — so what is asserted
   * is the half that is observable: when it is over, neither directory holds anything but what it should. A
   * leftover aside-copy fails this wherever it was left.
   */
  it('leaves nothing behind in either directory', () => {
    const { root, staged, dest, stagingParent } = tree();
    replaceDir(staged, dest);
    expect(entries(root)).toEqual(['.temp', 'dist']);
    expect(entries(stagingParent)).toEqual([]);
  });

  it('removes the staged tree and leaves the destination alone when the move fails', () => {
    const { staged, dest } = tree();
    fs.rmSync(staged, { recursive: true });
    expect(() => replaceDir(staged, dest)).toThrow();
    expect(entries(dest)).toEqual(['old.js']);
  });

  /**
   * **Where the aside-copy goes**, asked on the one path that leaves one on disk: the old tree cannot be
   * removed, so the swap stands and the tree it replaced stays. A caller stages somewhere it has arranged to be
   * ignored, and the directory holding the destination is usually tracked — so an aside-copy beside the
   * destination is a directory `git ls-files -co` reports for as long as a build runs, which is where the specs
   * over the whole repository take their files from.
   *
   * It is also the case for the other half of that path: the swap has already happened when the removal fails,
   * so failing the call would report a build that did not happen and have its caller drop a stamp describing
   * the tree now in place.
   *
   * Not on Windows, where no permission of a folder keeps what is in it from being removed. What does is a file that is
   * open, and with one of those in it the tree can't be moved aside in the first place.
   */
  it.skipIf(process.platform === 'win32')('keeps a previous tree it cannot remove beside the staged one, and reports the swap', () => {
    const { root, staged, dest, stagingParent } = tree();
    // A sub-directory nothing may unlink from. Not `dest` itself: renaming a directory rewrites its `..`, so
    // taking write permission off it would stop the first rename rather than the removal after the last
    const locked = path.join(dest, 'locked');
    fs.mkdirSync(locked);
    fs.writeFileSync(path.join(locked, 'pinned.js'), 'pinned');
    fs.chmodSync(locked, 0o500);
    const aside = (dir: string) => entries(dir).filter((e) => e.includes('.retired-'));
    try {
      replaceDir(staged, dest);
      expect(entries(dest), 'the swap stands — a leftover is litter, not a failure').toEqual(['new.js']);
      expect(aside(stagingParent), 'the previous tree is kept beside the staged one').toHaveLength(1);
      expect(aside(root), 'nothing is left in the directory holding the destination').toEqual([]);
      expect(entries(path.join(stagingParent, aside(stagingParent)[0], 'locked'))).toEqual(['pinned.js']);
    } finally {
      for (const d of aside(stagingParent)) fs.chmodSync(path.join(stagingParent, d, 'locked'), 0o700);
    }
  });

  it('keeps the prior tree available until synchronous acceptance and removes it after commit', () => {
    const { root, staged, dest, stagingParent } = tree();
    try {
      let accepted = false;
      replaceDir(staged, dest, () => {
        expect(fs.readFileSync(path.join(dest, 'new.js'), 'utf8')).toBe('new');
        const previous = entries(stagingParent).find((name) => name.includes('.previous-'))!;
        expect(fs.readFileSync(path.join(stagingParent, previous, 'old.js'), 'utf8')).toBe('old');
        accepted = true;
      });
      expect(accepted).toBe(true);
      expect(entries(stagingParent)).toEqual([]);
      expect(entries(dest)).toEqual(['new.js']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('restores the complete prior directory after candidate acceptance refuses', () => {
    const { root, staged, dest, stagingParent } = tree();
    try {
      fs.mkdirSync(path.join(dest, 'assets'));
      fs.writeFileSync(path.join(dest, 'assets', 'old.txt'), 'old asset');
      const refusal = new Error('candidate refused');
      expect(() =>
        replaceDir(staged, dest, () => {
          throw refusal;
        }),
      ).toThrow(refusal);
      expect(entries(dest)).toEqual(['assets', 'old.js']);
      expect(fs.readFileSync(path.join(dest, 'assets', 'old.txt'), 'utf8')).toBe('old asset');
      expect(entries(stagingParent)).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('removes a refused first installation instead of leaving an unaccepted directory', () => {
    const { root, staged, dest, stagingParent } = tree();
    try {
      fs.rmSync(dest, { recursive: true });
      expect(() =>
        replaceDir(staged, dest, () => {
          throw new Error('refused');
        }),
      ).toThrow('refused');
      expect(fs.existsSync(dest)).toBe(false);
      expect(entries(stagingParent)).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('preserves another replacement and the old backup when rollback no longer owns the destination', () => {
    const { root, staged, dest, stagingParent } = tree();
    try {
      const claimed = path.join(root, 'other');
      fs.mkdirSync(claimed);
      fs.writeFileSync(path.join(claimed, 'other.js'), 'other');
      expect(() =>
        replaceDir(staged, dest, () => {
          fs.renameSync(dest, path.join(root, 'displaced'));
          fs.renameSync(claimed, dest);
          throw new Error('refused');
        }),
      ).toThrow('rollback failed');
      expect(entries(dest)).toEqual(['other.js']);
      const previous = entries(stagingParent).find((name) => name.includes('.previous-'))!;
      expect(entries(path.join(stagingParent, previous))).toEqual(['old.js']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('recoverReplacedDir', () => {
  /** Sets the destination aside as `replaceDir` does, named for a step of it */
  const setAside = (dest: string, parent: string, kind: 'previous' | 'retired') => {
    const aside = path.join(parent, stagingDirName(path.basename(dest), kind));
    fs.renameSync(dest, aside);
    return aside;
  };

  it('puts the previous tree back when its replacement never came', () => {
    const { staged, dest, stagingParent } = tree();
    setAside(dest, stagingParent, 'previous');
    recoverReplacedDir(stagingParent, dest);
    expect(entries(dest)).toEqual(['old.js']);
    // What was being staged is its owner's to make again
    expect(entries(stagingParent)).toEqual([path.basename(staged)]);
  });

  it.each(['previous', 'retired'] as const)('removes a %s tree once the replacement is in place', (kind) => {
    const { staged, dest, stagingParent } = tree();
    setAside(dest, stagingParent, kind);
    fs.renameSync(staged, dest);
    recoverReplacedDir(stagingParent, dest);
    expect(entries(dest)).toEqual(['new.js']);
    expect(entries(stagingParent)).toEqual([]);
  });

  it("leaves another destination's trees alone, and has nothing to do where nothing was staged", () => {
    const { root, dest, stagingParent } = tree();
    const other = path.join(stagingParent, stagingDirName('other', 'previous'));
    fs.mkdirSync(other);
    recoverReplacedDir(stagingParent, dest);
    expect(fs.existsSync(other)).toBe(true);
    expect(() => recoverReplacedDir(path.join(root, 'absent'), dest)).not.toThrow();
  });
});
