import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMMANDS, runCommand } from '../../src/command-tree';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('explicit app and pack command routing', () => {
  it('advertises export in pack help without loading its handler', async () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const load = vi.spyOn(COMMANDS.pack.children.export, 'load');
    await runCommand(['pack']);
    await runCommand(['pack', '--help']);
    const help = output.mock.calls.flat().join('\n');
    expect(help).toMatch(/^  export +Write an installable pack archive and checksum$/m);
    expect(help).not.toMatch(/^  archive\s/m);
    expect(load).not.toHaveBeenCalled();
  });

  it('routes pack export to the export handler', async () => {
    const exportPack = vi.fn(async () => {});
    vi.spyOn(COMMANDS.pack.children.export, 'load').mockResolvedValue(exportPack);
    await runCommand(['pack', 'export', '--out', '.apack/release']);
    expect(exportPack).toHaveBeenCalledWith(['--out', '.apack/release']);
  });

  it('rejects the removed pack archive command', async () => {
    await expect(runCommand(['pack', 'archive'])).rejects.toThrow('Unknown command: apack pack archive.');
  });

  it.each(['dev', 'drive', 'test', 'build', 'init', 'clean'])('rejects removed root %s', async (name) => {
    await expect(runCommand([name])).rejects.toThrow('Unknown command');
  });

  it('routes the app and the pack command of one name to separate handlers with their own arguments', async () => {
    const app = vi.fn(async () => {});
    const pack = vi.fn(async () => {});
    vi.spyOn(COMMANDS.install, 'load').mockResolvedValue(app);
    vi.spyOn(COMMANDS.pack.children.install, 'load').mockResolvedValue(pack);
    await runCommand(['install', '--channel', 'beta']);
    await runCommand(['pack', 'install', './demo']);
    expect(app).toHaveBeenCalledWith(['--channel', 'beta']);
    expect(pack).toHaveBeenCalledWith(['./demo']);
  });

  it.each(['build', 'validate', 'init', 'install'] as const)('does not execute %s when --help is requested', async (name) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const load = vi.spyOn(COMMANDS.pack.children[name], 'load');
    await runCommand(['pack', name, '--help']);
    expect(load).not.toHaveBeenCalled();
  });

  it('says what each option of pack build does, and leaves none out', async () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { takes } = COMMANDS.pack.children.build;
    await runCommand(['pack', 'build', '--help']);
    const help = output.mock.calls.flat().join('\n');
    expect(takes.flags.length).toBeGreaterThan(0);
    for (const flag of takes.flags) expect(help).toMatch(new RegExp(`^  ${flag} +\\S`, 'm'));
  });

  it('prints pack uninstall help without invoking the handler', async () => {
    const output = vi.spyOn(console, 'log').mockImplementation(() => {});
    const handler = vi.spyOn(COMMANDS.pack.children.uninstall, 'load');
    await runCommand(['pack', 'uninstall', '--help']);
    expect(handler).not.toHaveBeenCalled();
    expect(output.mock.calls.flat().join('\n')).toContain('Usage: apack pack uninstall');
  });

  it('rejects unknown namespace operations rather than archiving', async () => {
    await expect(runCommand(['pack', 'typo'])).rejects.toThrow('apack pack typo');
  });
});
