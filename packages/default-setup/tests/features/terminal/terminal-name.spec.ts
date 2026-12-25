// What a terminal is called when nobody has named it.
//
// `cwd.split('/').filter(Boolean).pop()` is wrong in two ways: a Windows path has no forward slashes and comes back
// whole, so a tab would show `C:\Users\someone\project` where every other tab shows a word; and `/` has no last
// part, so a terminal there would have no name.
import { describe, expect, it } from 'vitest';
import { nameOfTerminal, terminalNameFor } from '#features/terminal/terminal-name.ts';

describe('what a terminal is called', () => {
  it('takes the last part of a POSIX path', () => {
    expect(terminalNameFor('/Users/someone/project')).toBe('project');
    expect(terminalNameFor('/Users/someone/project/')).toBe('project');
  });

  it('takes the last part of a Windows path, which has no forward slashes in it', () => {
    expect(terminalNameFor('C:\\Users\\someone\\project')).toBe('project');
    expect(terminalNameFor('C:\\Users\\someone\\project\\')).toBe('project');
  });

  it('names a drive root by its drive', () => {
    expect(terminalNameFor('C:\\')).toBe('C:');
    expect(terminalNameFor('d:\\')).toBe('D:');
  });

  it('names the POSIX root by what it is', () => {
    expect(terminalNameFor('/')).toBe('/');
  });

  it('answers nothing when the path says nothing, so the caller can fall back to the title', () => {
    expect(terminalNameFor(undefined)).toBeUndefined();
    expect(terminalNameFor('')).toBeUndefined();
    expect(terminalNameFor('   ')).toBeUndefined();
  });

  it('handles a mixed path, which a shell on Windows will happily report', () => {
    expect(terminalNameFor('C:/Users/someone/project')).toBe('project');
  });
});

// The backend takes a title from the folder and keeps it current. A name taken from there again would override a title that
// was given as the terminal was made
describe('what a tab and a row call it', () => {
  const terminal = { title: 'Claude Code', cwd: '/repo/packages/server' };

  it('is the name somebody gave it', () => {
    expect(nameOfTerminal({ ...terminal, customTitle: 'build' })).toBe('build');
  });

  it('is its own title when nobody has, and not the folder it happens to be in', () => {
    expect(nameOfTerminal(terminal)).toBe('Claude Code');
    expect(nameOfTerminal({ ...terminal, customTitle: '' })).toBe('Claude Code');
  });
});
