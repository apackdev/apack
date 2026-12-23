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

it('keeps the end of a thought in view while it grows, until the person scrolls away', async () => {
  // Nothing has a height in jsdom, so what is scrolled has the ones given here
  let height = 1000;
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
  const props = reactive({ content: 'First', label: 'Thinking', state: 'streaming' });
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
