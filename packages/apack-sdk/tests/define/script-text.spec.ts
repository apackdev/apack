import { describe, expect, it } from 'vitest';
import { scriptText } from '../../src/define/script-text.ts';

/** What the text of a script does when it is compiled with nothing but its five names */
const runText = (text: string, scope: Record<string, unknown>): Promise<unknown> => {
  const AsyncFunction = (async () => {}).constructor as new (...args: string[]) => (...given: unknown[]) => Promise<unknown>;
  return new AsyncFunction('params', 'services', text)(scope.params, scope.services);
};

/** A function as a source has it. What runs these specs writes one its own way before `toString` answers */
const written = (source: string) => Object.assign(() => undefined, { toString: () => source });

describe('the text of a script a pack ships', () => {
  const forms = {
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

  it.each(Object.entries(forms))('does what the script does: %s', async (_form, run) => {
    const own = await (run as (given: typeof scope) => unknown)(scope);
    expect(await runText(scriptText(run)!, scope)).toEqual(own);
  });

  it('is all that stands between the braces, its comments and blank lines too', () => {
    const run = written(`async run({ params, services }) {
      // Only what is new
      if (params.n < 0) {
        return 'less';
      }

      return services.add(params.n);
    }`);
    expect(scriptText(run)).toBe(`// Only what is new
      if (params.n < 0) {
        return 'less';
      }

      return services.add(params.n);`);
  });

  it.each([
    ['what it answers', `({ params }) =>\n  // Twice as many,\n  /* and\n  no more */\n  params.n * 2`],
    ['its braces', '({ params }) => /* {n} */ {\n  return params.n * 2;\n}'],
  ])('does what an arrow does that has a comment before %s', async (_what, source) => {
    expect(await runText(scriptText(written(source))!, scope)).toBe(4);
  });

  it.each([
    ['an argument that is not taken apart', (scope: { params: object }) => scope.params],
    ['a name that was changed', ({ params: given }: { params: object }) => given],
    ['a name scripts do not have', ({ window }: { window: object }) => window],
  ])('is none for %s', (_what, run) => {
    expect(scriptText(run)).toBeUndefined();
  });
});
