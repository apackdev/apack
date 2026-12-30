// What the chat shows of an agent's thoughts and of the tools it used
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { byRole, mount, press, unmountAll } from '@apackdev/sdk/testing/fe';
import ThinkingBlock from '../../../src/extensions/blocks/display/ThinkingBlock.vue';
import ToolActivityBlock from '../../../src/extensions/blocks/display/ToolActivityBlock.vue';

const sendToSurface = vi.hoisted(() => vi.fn());
/** The arguments the block's details are asked for with, as they now are: null while it asks for nothing */
const asked = vi.hoisted(() => ({ with: (): unknown => undefined }));
vi.mock('#generated/events.ts', () => ({ sendToSurface }));
vi.mock('#generated/fe.ts', () => ({
  useFeature: () => ({
    view: {
      entryDetails: (args: () => unknown) => {
        asked.with = args;
        return { data: undefined };
      },
    },
  }),
}));

afterEach(() => {
  unmountAll();
  sendToSurface.mockReset();
});

const ENTRIES = [{ id: 'e1', tool: 'Bash', summary: 'npm test', status: 'ok', durationMs: 1200, outputSummary: '3 passed' }];

/** Opens or closes the row of this name, from the keyboard */
async function toggle(name: string) {
  byRole('button', name).focus();
  await press('Enter');
}

it('opens by itself when a tool fails, unless the person closed it', async () => {
  const props = reactive({ entries: ENTRIES, state: 'streaming', label: 'Tools' });
  const root = await mount(ToolActivityBlock, props);
  expect(root.textContent).not.toContain('3 passed');
  props.state = 'error';
  await nextTick();
  expect(root.textContent).toContain('3 passed');

  const closed = reactive({ entries: ENTRIES, state: 'streaming', label: 'More tools' });
  const other = await mount(ToolActivityBlock, closed);
  await toggle('More tools');
  await toggle('More tools');
  closed.state = 'error';
  await nextTick();
  expect(other.textContent).not.toContain('3 passed');
});

it('says of a tool that is not over whether it runs or waits for the user', async () => {
  const entries = [
    { id: 'e1', tool: 'Read', kind: 'read', summary: 'notes.txt', status: 'ok' },
    { id: 'e2', tool: 'Bash', kind: 'run', summary: 'npm test', status: 'running' },
    { id: 'e3', tool: 'Bash', kind: 'run', summary: 'npm run lint', status: 'running' },
  ];
  const props = reactive({ entries, state: 'waiting' });
  const root = await mount(ToolActivityBlock, props);
  expect(root.textContent, 'the first is asked about first').toContain('npm test');
  await toggle('Read 1 file · waiting to run 2 commands');
  const how = () =>
    Array.from(root.querySelectorAll('li'), (row) => row.querySelector('[role]')!).map((sign) => sign.ariaLabel ?? sign.textContent);
  expect(how()).toEqual(['Done', 'Waiting', 'Waiting']);

  props.state = 'streaming';
  await nextTick();
  expect(how()).toEqual(['Done', 'Running', 'Running']);
});

it('says of a tool that was not allowed that it was denied, with why, and of one that was cut short that it was stopped', async () => {
  const entries = [
    { id: 'e1', tool: 'Bash', kind: 'run', summary: 'rm notes.txt', status: 'denied', outputSummary: 'A rule of yours forbids it' },
    { id: 'e2', tool: 'Bash', kind: 'run', summary: 'npm test', status: 'stopped' },
  ];
  const root = await mount(ToolActivityBlock, { entries, state: 'done' });
  expect(root.textContent, 'which opens nothing by itself').not.toContain('A rule of yours forbids it');
  await toggle('1 tool denied · 1 tool stopped');
  expect(Array.from(root.querySelectorAll('li [role=img]'), (sign) => sign.ariaLabel)).toEqual(['Denied', 'Stopped']);
  expect(root.textContent).toContain('A rule of yours forbids it');
});

it('asks for what the tools were given only while it is open', async () => {
  await mount(ToolActivityBlock, { entries: ENTRIES, state: 'done', label: 'Tools', blockId: 'Block-1' });
  expect(asked.with()).toBeNull();
  await toggle('Tools');
  expect(asked.with()).toEqual({ blockId: 'Block-1' });
});

it('leads to the changes a turn made', async () => {
  await mount(ToolActivityBlock, {
    entries: ENTRIES,
    state: 'done',
    label: 'Tools',
    artifactRef: { artifactId: 'Artifact-1', label: '2 files' },
  });
  await toggle('View changes (2 files)');
  expect(sendToSurface).toHaveBeenCalledExactlyOnceWith('threads', { type: 'SELECT_ARTIFACT', artifactId: 'Artifact-1' });
});

it.each([
  ['Thinking', { state: 'streaming' }],
  ['Thought for 0.5 s', { state: 'done', durationMs: 500 }],
  ['Thought', { state: 'done' }],
])('is called "%s" where what an agent thought is %j', async (title, props) => {
  const root = await mount(ThinkingBlock, { content: 'Low water first', ...props });
  expect(root.querySelector('button')!.ariaLabel).toBe(title);
});

it('keeps the end of a thought in view while it grows, until the person scrolls away', async () => {
  // Nothing has a height in jsdom, so what is scrolled has the ones given here
  let height = 1000;
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const props = reactive({ content: 'First', state: 'streaming' });
  const root = await mount(ThinkingBlock, props);
  const body = root.querySelector('p')!.parentElement!;
  const grow = async () => {
    height += 100;
    props.content += ' and more';
    await nextTick();
  };

  await grow();
  expect(body.scrollTop).toBe(1100);

  body.scrollTop = 200;
  body.dispatchEvent(new Event('scroll'));
  await grow();
  expect(body.scrollTop).toBe(200);

  body.scrollTop = 900;
  body.dispatchEvent(new Event('scroll'));
  await grow();
  expect(body.scrollTop).toBe(1300);
});
