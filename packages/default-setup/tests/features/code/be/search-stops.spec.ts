// A search that is stopped while ripgrep reads. A folder is always read to its end, so ripgrep is given a pipe to read too,
// by the file of options it looks for: it reads that for as long as somebody has it open to write.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { searchFiles } from '#features/code/be/file-search.ts';

let dir: string;
/** This spec's own hold on the pipe, which is what keeps ripgrep reading: closing it is the end of its input */
let held: number | undefined;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-stops-'));
});
afterEach(() => {
  // A ripgrep nothing stopped reads the end of its input here and exits, so none is left behind whatever the case made of it
  if (held !== undefined) fs.closeSync(held);
  held = undefined;
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

// A named pipe is what makes a search that cannot finish: Windows has none to make
it.skipIf(process.platform === 'win32')('ends ripgrep when the search is stopped, and answers with why', async () => {
  const pipe = path.join(dir, 'never-ends');
  await execFileWhileWorking('mkfifo', [pipe]);
  const options = path.join(dir, 'options');
  fs.writeFileSync(options, `${pipe}\n`);
  vi.stubEnv('RIPGREP_CONFIG_PATH', options);

  const stopping = new AbortController();
  const search = searchFiles({ folder: dir, query: 'needle' }, () => {}, stopping.signal);
  // It opens for writing alone only while something has it open to read, so ripgrep is reading once it does
  await vi.waitFor(() => {
    held = fs.openSync(pipe, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK);
  });
  const reason = new Error('superseded');
  stopping.abort(reason);

  // Settles at all only because ripgrep exited: nothing else ends its read
  await expect(search).rejects.toBe(reason);
});
