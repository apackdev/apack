// The code feature's CLI resolution: with no stored path and nothing at the known locations, a CLI resolves to its
// command name
import { afterEach, describe, expect, it, vi } from 'vitest';

const execFileMock = vi.hoisted(() => vi.fn());

vi.mock('@apackdev/sdk/progress', () => ({
  execFileWhileWorking: execFileMock,
}));

vi.mock('fs', () => ({
  constants: { X_OK: 1 },
  accessSync: vi.fn(() => {
    throw new Error('not executable');
  }),
  existsSync: vi.fn(() => false),
  readdirSync: vi.fn(() => []),
}));

afterEach(() => vi.unstubAllEnvs());

describe('resolveCliPath', () => {
  it.each([
    ['copilot', 'copilot'],
    ['claude-code', 'claude'],
    ['codex', 'codex'],
  ] as const)('falls back to the %s executable name', async (provider, executable) => {
    vi.resetModules();
    vi.stubEnv('APACK_ENV', 'production');
    execFileMock.mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));

    const { resolveCliPath } = await import('#features/code/be/utils/resolve-cli.ts');

    await expect(resolveCliPath(provider)).resolves.toBe(executable);
  });

  it.each(['claude-code', 'codex'] as const)('looks for no %s in a test run, whose agent would act as whoever runs it', async (agent) => {
    vi.resetModules();
    execFileMock.mockReset();

    const { resolveCliPath } = await import('#features/code/be/utils/resolve-cli.ts');

    await expect(resolveCliPath(agent)).rejects.toThrow(`A test run starts only the ${agent} set as its path, and none is set`);
    await expect(resolveCliPath(agent, '/not/there')).rejects.toThrow('nothing is at /not/there');
    expect(execFileMock).not.toHaveBeenCalled();
  });
});
