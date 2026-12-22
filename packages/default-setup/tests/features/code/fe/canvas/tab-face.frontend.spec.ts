// A tab of the code canvas used from the keyboard: its name selects it, and renaming it goes on from that name
import { afterEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { File } from 'lucide-vue-next';
import TabFace from '#features/code/fe/canvas/TabFace.vue';
import { button, input, mount, press, unmountAll } from '../../../../_support/page.ts';

afterEach(unmountAll);

const tab = { path: '/work/a.ts', content: '', originalContent: '', modified: false, language: 'plaintext' };

async function face() {
  const asked: unknown[] = [];
  const props = reactive({
    tab,
    icon: File,
    label: 'a.ts',
    isActive: false,
    isRenaming: false,
    isPinned: true,
    onSelect: () => asked.push('select'),
    onUnpin: () => asked.push('unpin'),
    onRename: (name: string) => {
      asked.push({ rename: name });
      props.isRenaming = false;
    },
    onCancelRename: () => {
      asked.push('cancel');
      props.isRenaming = false;
    },
  });
  await mount(TabFace, props);
  /** Starts a rename, as the tab's menu does, and waits for the field to take the focus */
  const rename = async () => {
    props.isRenaming = true;
    await vi.waitFor(() => expect(document.activeElement).toBe(input('Terminal name')));
  };
  return { asked, rename };
}

it('is selected once by pressing its name, and unpinned without being selected', async () => {
  const { asked } = await face();
  button('a.ts').focus();
  await press('Enter');
  expect(asked).toEqual(['select']);
  button('Unpin a.ts').focus();
  await press('Enter');
  expect(asked).toEqual(['select', 'unpin']);
});

it('gives its name the focus when a key ends the rename, whichever way it ends', async () => {
  const { asked, rename } = await face();
  await rename();
  input('Terminal name').value = 'server';
  input('Terminal name').dispatchEvent(new Event('input'));
  await press('Enter');
  expect(asked).toEqual([{ rename: 'server' }]);
  expect(document.activeElement).toBe(button('a.ts'));

  await rename();
  await press('Escape');
  expect(asked).toEqual([{ rename: 'server' }, 'cancel']);
  expect(document.activeElement).toBe(button('a.ts'));
});
