// `apack pack dev` over the built app, as an author has it: the pack's page is in the window that opens, and what is saved
// of it comes to that window.
//
// It needs the command, its dev server and the app for real. The app's page is a file, whose policy says what it may load,
// whose Vue can't put an edited component in the place of the one that is there, and which loads itself again only where
// Electron's guard lets it. In which order the command does what it does is held with a stand-in for the app, by
// `packages/apack-cli/tests/commands/dev-checkout.integration.spec.ts`.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test } from '@playwright/test';
import { answerWhileWorking, pollWhileWorking, processWork } from '@apackdev/sdk/progress';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { attachToApp, createAppDriver, waitForAppReady, type AttachedApp } from '@apackdev/testing';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const CLI = path.join(ROOT, 'packages/apack-cli/bin/apack.mjs');

const PAGE = `<script setup lang="ts">
import { word } from './word.ts';
</script>

<template>
  <p class="memo">A page with a {{ word }}</p>
</template>

<style>
.memo {
  color: rgb(1, 2, 3);
}
</style>
`;

/** A pack beside no other, with nothing installed but the apack packages, which are links to this checkout's */
function writePack(folder: string): string {
  const pack = packFixture({
    at: folder,
    files: { 'src/features/memos/page.vue': PAGE, 'src/features/memos/word.ts': "export const word = 'word';\n" },
  });
  fs.mkdirSync(path.join(pack, 'node_modules'));
  fs.symlinkSync(path.join(ROOT, 'node_modules', '@apackdev'), path.join(pack, 'node_modules', '@apackdev'), 'dir');
  return pack;
}

/** `apack pack dev` in `pack`, on a profile that goes with it, as a terminal starts it */
function startDev(pack: string, home: string) {
  // Without what this suite's own run is told by, which the command and its app would take for the author's word
  const inherited = Object.entries(process.env).filter(([name]) => !/^(APACK|ELECTRON|NODE|PACK|PLAYWRIGHT)_/.test(name));
  const child = spawn(process.execPath, [CLI, 'pack', 'dev', '--fresh', '--rm'], {
    cwd: pack,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...Object.fromEntries(inherited),
      // An app that isn't a test's looks for the programs of the agents in both, and starts the ones it finds
      HOME: home,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      PLAYWRIGHT_VISIBLE: process.env.PLAYWRIGHT_VISIBLE ?? '',
    },
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => (output += text));
  const ended = once(child, 'close') as Promise<[code: number | null, signal: NodeJS.Signals | null]>;
  const work = processWork(child.pid);
  return {
    /**
     * What `pattern` finds in what the command prints while it starts, waited for as long as the command works. An app that is
     * open always works, so a line that doesn't come after that would be waited for without an end: ask the window instead
     */
    printed: (pattern: RegExp): Promise<string> =>
      pollWhileWorking(
        () => {
          const found = pattern.exec(output);
          if (!found && (child.exitCode ?? child.signalCode) !== null) throw new Error('apack pack dev ended');
          return found?.[1];
        },
        { work, what: `apack pack dev printed nothing like ${pattern}: it` },
      ),
    /** Asks it to end, as `kill` does, and answers the code and the signal it ended with */
    end() {
      child.kill('SIGTERM');
      return answerWhileWorking(ended, { work, what: 'apack pack dev, told to end,' });
    },
    /** Keeps what it printed with the test's results */
    keepOutput: () => test.info().attach('apack pack dev', { body: output, contentType: 'text/plain' }),
  };
}

/** The pages the app has open, each by its file */
async function openPages(debugPort: string): Promise<string[]> {
  const targets = (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()) as { type: string; url: string }[];
  return targets.filter(({ type }) => type === 'page').map(({ url }) => path.basename(new URL(url).pathname));
}

test('a built app shows the page of a pack that is developed, and each edit of it', async () => {
  // The command is waited for as long as it works, and what the window shows as long as an assertion waits
  test.setTimeout(0);
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-dev-')));
  const home = path.join(folder, 'home');
  fs.mkdirSync(home);
  const pack = writePack(path.join(folder, 'pack'));
  const dev = startDev(pack, home);
  let attached: AttachedApp | undefined;
  try {
    const profile = await dev.printed(/^Profile .+\n +(.+)$/m);
    const debugPort = await dev.printed(/attachable on debug port (\d+)/);
    await dev.printed(/(Press Ctrl\+C to stop)/);
    // The app closes its splash once its window is there, and a connection made meanwhile fails with it
    await expect.poll(() => openPages(debugPort)).toEqual(['index.development.html']);
    attached = await attachToApp({ debugPort: Number(debugPort) });
    const { page } = attached;
    await waitForAppReady(page);
    await createAppDriver(page, test.info().outputDir).navigate('demo-pack/memos');
    const memo = page.locator('.memo');
    await expect(memo).toHaveText('A page with a word');

    /** Whether the window still has the document it had when it was last asked this */
    const marked = page.locator('html[data-seen]');
    const mark = () => page.evaluate(() => document.documentElement.setAttribute('data-seen', ''));
    /** Saves a file of the feature, once, with each text it holds written as another */
    const save = (name: string, ...edits: [was: string, now: string][]) => {
      const file = path.join(pack, 'src/features/memos', name);
      let text = fs.readFileSync(file, 'utf8');
      for (const [was, now] of edits) {
        expect(text).toContain(was);
        text = text.replace(was, now);
      }
      fs.writeFileSync(file, text);
    };
    /** Waits for the window to load again, which in a profile this new begins with the welcome */
    const loadsAgain = async () => {
      await expect(marked).toHaveCount(0);
      await waitForAppReady(page);
    };

    await test.step('an edit of its template', async () => {
      await mark();
      save('page.vue', ['A page', 'An edited page']);
      await loadsAgain();
      await expect(memo).toHaveText('An edited page with a word');
    });

    await test.step('an edit of its style, which changes in the page that is there', async () => {
      await expect(memo).toHaveCSS('color', 'rgb(1, 2, 3)');
      await mark();
      save('page.vue', ['rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
      await expect(memo).toHaveCSS('color', 'rgb(4, 5, 6)');
      await expect(marked).toHaveCount(1);
    });

    await test.step('an edit of what the feature declares, which the app is given in a build', async () => {
      await mark();
      save('feature.ts', ["label: 'Memos'", "label: 'Reminders'"]);
      await expect(page.getByRole('button', { name: 'Reminders', exact: true }).first()).toBeVisible();
      await expect(memo).toHaveText('An edited page with a word');
      await expect(marked).toHaveCount(1);
    });

    await test.step('a slip that leaves it without a page, and what repairs it', async () => {
      await mark();
      save('page.vue', ['An edited page', 'A last page'], ['6);\n}', '6);\n']);
      await loadsAgain();
      await expect(page.getByText('Something went wrong here')).toBeVisible();
      await expect(memo).toHaveCount(0);
      // Of its style alone, which would have changed in place in a page that is there
      await mark();
      save('page.vue', ['6);\n', '6);\n}']);
      await loadsAgain();
      await expect(memo).toHaveText('A last page with a word');
    });

    await attached.detach();
    attached = undefined;
    expect(await dev.end()).toEqual([0, null]);
    expect(fs.existsSync(profile), 'the profile is left').toBe(false);
  } finally {
    await attached?.detach();
    await dev.end();
    await dev.keepOutput();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
