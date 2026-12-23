/**
 * A tool the installed Claude Code CLI has to ask about, driven through the wrapper as a chat turn drives it.
 *
 * `query.spec.ts` proves what the wrapper does with a request; only the real CLI can say whether it sends one, given
 * the arguments and the open stdin the wrapper starts it with, and whether it takes the answer: an answer it cannot
 * read is a denial to it, and the turn goes on as if nothing were wrong.
 *
 * It talks to the user's own CLI and account, so it runs only when asked for:
 *
 *   RUN_INTEGRATION=1 npx vitest run tests/features/code/be/claude-code-permission-flow.spec.ts
 */

import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveForService } from '#features/code/be/utils/resolve-cli.ts';
import { query, type QueryHandle } from '#features/code/be/services/claude-code/query.ts';
import type { ControlRequestLine } from '#features/code/be/services/claude-code/types.ts';

const shouldRun = await (async () => {
  if (process.env.RUN_INTEGRATION !== '1') return false;
  try {
    await resolveForService('claude-code');
    return true;
  } catch {
    return false;
  }
})();

type Answer = Parameters<QueryHandle['respond']>[1];

/** Asks for one edit of a file in a folder of its own, and answers every tool it is asked about with `answer` */
async function editWith(answer: (input: Record<string, unknown>) => Answer) {
  const cwd = await mkdtemp(join(tmpdir(), 'claude-permission-'));
  const target = join(cwd, 'target.txt');
  await writeFile(target, 'original\n');

  const handle = await query({
    prompt: 'Change the word "original" to "replaced" in target.txt, in the current directory. Call the Edit tool directly.',
    cwd,
    permissionMode: 'default',
    // Edit is left out, so the CLI has to ask about it
    allowedTools: ['Read', 'Glob', 'Grep'],
    maxTurns: 5,
    surfaceControlRequests: true,
  });

  const asked: Array<{ tool: string; input: Record<string, unknown> }> = [];
  for await (const line of handle.events) {
    if (line.type === 'result') break;
    if (line.type !== 'control_request') continue;
    const { request_id, request } = line as ControlRequestLine;
    const input = request.input as Record<string, unknown>;
    asked.push({ tool: request.tool_name as string, input });
    handle.respond(request_id, answer(input));
  }
  // A denied turn may end either way, and what matters here is what was asked and what the file holds
  await handle.result.catch(() => undefined);
  await handle.close();
  return { asked, target, content: await readFile(target, 'utf-8') };
}

describe.skipIf(!shouldRun)('the installed CLI, asked for a tool it may not use on its own', () => {
  it('asks, naming the tool and the file, and leaves the file alone when denied', async () => {
    const { asked, content } = await editWith(() => ({ behavior: 'deny', message: 'Denied by the test' }));

    expect(asked[0]?.tool).toMatch(/^(Edit|Write|NotebookEdit)$/);
    expect(String(asked[0]?.input.file_path)).toContain('target.txt');
    expect(content).toBe('original\n');
  });

  it('runs the tool once it is allowed with the input it proposed', async () => {
    const { asked, content } = await editWith((input) => ({ behavior: 'allow', updatedInput: input }));

    expect(asked.length).toBeGreaterThan(0);
    expect(content).toBe('replaced\n');
  });
});
