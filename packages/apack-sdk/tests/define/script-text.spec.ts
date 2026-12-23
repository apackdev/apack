import { describe, expect, it } from 'vitest';
import { scriptText } from '../../src/define/script-text.ts';

/** What the text of a script does when it is compiled with nothing but its five names */
const runText = (text: string, scope: Record<string, unknown>): Promise<unknown> => {
  const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (...given: unknown[]) => Promise<unknown>;
  return new AsyncFunction('params', 'services', text)(scope.params, scope.services);
};

describe('the text of a script a pack ships', () => {
  const written = {
    method({ params, services }: { params: { n: number }; services: { add(n: number): number } }) {
      if (params.n < 0) {
        return 'less';
      }

      return services.add(params.n);
    },
    async later({ params }: { params: { n: number } }) {
      await Promise.resolve();
      return params.n;
    },
    short: ({ params }: { params: { n: number } }) => params.n * 2,
    made: ({ params }: { params: { n: number } }) => ({ n: params.n }),
    block: async ({ params }: { params: { n: number } }) => {
      return [params.n];
    },
    plain: function ({ params }: { params: { n: number } }) {
      return params.n;
    },
    nothing() {
      return 'nothing';
    },
  };
  const scope = { params: { n: 2 }, services: { add: (n: number) => n + 1 } };

  it.each(Object.entries(written))('does what the script does: %s', async (id, run) => {
    const own = await (run as (given: typeof scope) => unknown)(scope);
    expect(await runText(scriptText(id, run), scope)).toEqual(own);
  });

  it('starts at the edge, with its comments and blank lines, as code that was written there', () => {
    // As a source has it. What runs these specs writes a function its own way before `toString` answers
    const source = `async run({ params, services }                    ) {
      // Only what is new
      if (params.n < 0) {
        return 'less';
      }

      return services.add(params.n);
    }`;
    const run = Object.assign(() => undefined, { toString: () => source });
    expect(scriptText('mine', run)).toBe(`// Only what is new
if (params.n < 0) {
  return 'less';
}

return services.add(params.n);`);
  });

  it.each([
    ['an argument that is not taken apart', (scope: { params: object }) => scope.params],
    ['a name that was changed', ({ params: given }: { params: object }) => given],
    ['a name scripts do not have', ({ window }: { window: object }) => window],
  ])('is refused for %s', (_what, run) => {
    expect(() => scriptText('mine', run)).toThrow('Write the script "mine" as `run({ params, services }) { … }`');
  });
});
