// @vitest-environment jsdom
// A tree from the keyboard and with the mouse: walking it, choosing in it, renaming in place, and moving what is in it
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import { byRole, mount, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import Tree, { type TreeMove, type TreeNode, type TreePlace } from '../../src/design/Tree.vue';

afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const node = (id: string, children?: TreeNode<string>[], more: Partial<TreeNode<string>> = {}): TreeNode<string> => ({
  id,
  name: id,
  children,
  data: `the ${id}`,
  ...more,
});
const files = () => [node('src', [node('app.ts'), node('index.ts')]), node('docs', []), node('readme.md')];

const tree = () => document.querySelector<HTMLElement>('[role="tree"]')!;
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')];
const nameOf = (row: Element) => row.textContent!.trim();
const names = () => rows().map(nameOf);
const row = (name: string) => rows().find((element) => nameOf(element) === name)!;
const chosen = () =>
  rows()
    .filter((element) => element.getAttribute('aria-selected') === 'true')
    .map(nameOf);
/** What the tree says the keys are on */
const active = () => nameOf(document.getElementById(tree().getAttribute('aria-activedescendant')!)!);
const said = () => document.querySelector('[data-announcements]')?.textContent;

type Props = Record<string, unknown> & { nodes: TreeNode<string>[] };

async function openTree(given: Partial<Props> = {}, slots: Record<string, (scope: never) => unknown> = {}) {
  const events = vi.fn<(name: string, ...given: unknown[]) => void>();
  const listen = Object.fromEntries(
    ['open', 'keep', 'load', 'rename', 'rename-end', 'remove', 'move', 'drop-files'].map((name) => [
      `on${name.replace(/(^|-)([a-z])/g, (_match, _dash, letter: string) => letter.toUpperCase())}`,
      (...values: unknown[]) =>
        events(
          name,
          ...values.map((value) => (value !== null && typeof value === 'object' && 'data' in value ? (value as TreeNode).id : value)),
        ),
    ]),
  );
  const held = await mountHeld<Props>(
    Tree,
    { label: 'Files', nodes: files(), expanded: ['src'], selection: [], ...listen, ...given },
    ['expanded', 'selection'],
    slots,
  );
  tree().focus();
  await nextTick();
  return { ...held, events };
}

function click(element: Element, given: MouseEventInit = {}) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...given }));
  return nextTick();
}

describe('from the keyboard', () => {
  it('walks the rows that are shown, choosing the one it is on', async () => {
    await openTree();
    expect(active()).toBe('src');
    await press('ArrowDown');
    expect([active(), chosen()]).toEqual(['app.ts', ['app.ts']]);
    await press('End');
    expect(active()).toBe('readme.md');
    await press('ArrowDown');
    expect(active()).toBe('readme.md');
    await press('Home');
    expect(active()).toBe('src');
  });

  it('opens a branch, goes into it, and comes back out of it', async () => {
    const { props } = await openTree({ expanded: [] });
    expect(names()).toEqual(['src', 'docs', 'readme.md']);
    await press('ArrowRight');
    expect(props.expanded).toEqual(['src']);
    expect(row('src').getAttribute('aria-expanded')).toBe('true');
    expect(row('readme.md').hasAttribute('aria-expanded')).toBe(false);
    await press('ArrowRight');
    expect(active()).toBe('app.ts');
    await press('ArrowLeft');
    expect(active()).toBe('src');
    await press('ArrowLeft');
    expect(names()).toEqual(['src', 'docs', 'readme.md']);
  });

  it('goes to what is typed, and to the next with the same letter', async () => {
    await openTree({ nodes: [node('alpha'), node('beta'), node('bravo'), node('bravado')] });
    await press('b');
    expect(active()).toBe('beta');
    await press('r');
    expect(active()).toBe('bravo');
    // After a pause a letter starts anew, past the row it is on
    vi.useFakeTimers({ toFake: ['performance'] });
    vi.advanceTimersByTime(60_000);
    await press('b');
    expect(active()).toBe('bravado');
  });

  it('opens what it is on, and leaves the keys it has no use for', async () => {
    const { events } = await openTree();
    await press('End');
    await press('Enter');
    await press(' ');
    expect(events.mock.calls).toEqual([
      ['open', 'readme.md'],
      ['open', 'readme.md'],
    ]);
    expect(await press('F5')).toBe(true);
    expect(await press('F2')).toBe(true);
    expect(await press('s', { metaKey: true })).toBe(true);
    expect(await press(' ', { ctrlKey: true })).toBe(true);
  });

  it('chooses several with Shift, one more with Cmd, and all of them', async () => {
    const { props } = await openTree({ multiple: true });
    await press('ArrowDown');
    await press('ArrowDown', { shiftKey: true });
    await press('ArrowDown', { shiftKey: true });
    expect(chosen()).toEqual(['app.ts', 'index.ts', 'docs']);
    await press('ArrowUp', { shiftKey: true });
    expect(chosen()).toEqual(['app.ts', 'index.ts']);

    // The keys go on without the selection, and add to it where they stop
    await press('End', { metaKey: true });
    expect(chosen()).toEqual(['app.ts', 'index.ts']);
    await press('Enter', { metaKey: true });
    expect(chosen()).toEqual(['app.ts', 'index.ts', 'readme.md']);
    expect(said()).toBe('3 selected');

    await press('a', { metaKey: true });
    expect(chosen()).toEqual(names());
    await press('Escape');
    expect(props.selection).toEqual([]);
    expect(await press('Escape'), 'with nothing selected it is not the tree’s').toBe(true);
  });

  it('takes a row in or out once, however long its keys are held', async () => {
    await openTree({ multiple: true });
    await press('Enter', { metaKey: true });
    await press('Enter', { metaKey: true, repeat: true });
    expect(chosen()).toEqual(['src']);
  });

  it('selects from what is selected still, whatever was taken out of it since', async () => {
    const { props } = await openTree({ multiple: true });
    await press('ArrowDown');
    await press('End', { metaKey: true });
    await press('Enter', { metaKey: true });
    await press('Enter', { metaKey: true });
    expect(chosen()).toEqual(['app.ts']);
    await press('ArrowUp', { shiftKey: true });
    expect(chosen(), 'from app.ts, and not from what was taken out last').toEqual(['app.ts', 'index.ts', 'docs']);

    // With nothing selected it starts where the keys are
    await press('Escape');
    await press('ArrowUp', { shiftKey: true });
    expect(chosen()).toEqual(['index.ts', 'docs']);

    // What it started at can go
    props.nodes = [node('src', [node('app.ts')]), node('readme.md')];
    props.selection = ['docs'];
    await nextTick();
    await press('Home', { shiftKey: true });
    expect(chosen()).toEqual(['src']);
  });

  it('keeps what is open already, as pressing it twice does', async () => {
    const nodes = [node('app.ts', undefined, { isCurrent: true }), node('index.ts')];
    const { events } = await openTree({ nodes });
    await press(' ');
    await press('ArrowDown');
    await press(' ');
    expect(events.mock.calls).toEqual([
      ['open', 'app.ts'],
      ['keep', 'app.ts'],
      ['open', 'index.ts'],
    ]);
  });

  it('asks for the menu of the row the keys are on, and takes the keys back when it closes', async () => {
    const menu = vi.fn((clicked: TreeNode<string> | undefined) => (clicked?.id === 'src' ? [] : [{ label: `Copy ${clicked?.id}` }]));
    await openTree({ menu });
    expect(await press('F10', { shiftKey: true }), 'nothing is offered for it, so the key is left alone').toBe(true);
    await press('End');
    await press('F10', { shiftKey: true });
    await settle();
    expect(byRole('menuitem', 'Copy readme.md')).toBeTruthy();
    await press('Escape');
    await settle();
    expect(document.activeElement).toBe(tree());
    await press('ContextMenu');
    await settle();
    expect(byRole('menuitem', 'Copy readme.md')).toBeTruthy();
  });

  it('goes on from where a row was that is gone', async () => {
    const { props } = await openTree({ nodes: ['one', 'two', 'three'].map((name) => node(name)) });
    await press('ArrowDown');
    props.nodes = ['one', 'three'].map((name) => node(name));
    await nextTick();
    expect(active()).toBe('three');
    props.nodes = [node('one')];
    await nextTick();
    expect(active()).toBe('one');
  });

  it('is passed over by Tab while there is nothing in it', async () => {
    const { props } = await openTree({ nodes: [] });
    expect(tree().tabIndex).toBe(-1);
    props.nodes = files();
    await nextTick();
    expect(tree().tabIndex).toBe(0);
  });

  it('removes all that is chosen, a branch with what is under it', async () => {
    const { events } = await openTree({ multiple: true });
    await press('ArrowDown', { shiftKey: true });
    await press('ArrowDown', { shiftKey: true });
    await press('ArrowDown', { shiftKey: true });
    await press('Delete');
    expect(events.mock.calls.map(([name, nodes]) => [name, (nodes as TreeNode[]).map(({ id }) => id)])).toEqual([
      ['remove', ['src', 'docs']],
    ]);
  });
});

describe('with the mouse', () => {
  it('chooses and opens what is pressed, a branch with its children', async () => {
    const { events, props } = await openTree();
    await click(row('readme.md'));
    expect(chosen()).toEqual(['readme.md']);
    await click(row('src'));
    expect(props.expanded).toEqual([]);
    expect(events.mock.calls).toEqual([
      ['open', 'readme.md'],
      ['open', 'src'],
    ]);
  });

  it('opens a branch only with its arrow where a branch is something to open itself', async () => {
    const { events, props } = await openTree({ pressExpands: false, expanded: [] });
    await click(row('src'));
    expect(props.expanded).toEqual([]);
    expect(events.mock.calls).toEqual([['open', 'src']]);
    await click(row('src').querySelector('[data-tree-chevron]')!);
    expect(props.expanded).toEqual(['src']);
    expect(events).toHaveBeenCalledOnce();
  });

  it('keeps what is pressed twice, without closing what the first press opened', async () => {
    const { events, props } = await openTree({ expanded: [] });
    await click(row('src'));
    await click(row('src'), { detail: 2 });
    row('src').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(props.expanded).toEqual(['src']);
    expect(events.mock.calls).toEqual([
      ['open', 'src'],
      ['keep', 'src'],
    ]);
  });

  it('chooses several with Cmd and Shift, without opening them', async () => {
    const { events } = await openTree({ multiple: true });
    await click(row('app.ts'), { metaKey: true });
    await click(row('readme.md'), { metaKey: true });
    expect(chosen()).toEqual(['app.ts', 'readme.md']);
    await click(row('app.ts'), { metaKey: true });
    expect(chosen()).toEqual(['readme.md']);
    await click(row('index.ts'), { shiftKey: true });
    expect(chosen(), 'from what is selected still').toEqual(['index.ts', 'docs', 'readme.md']);
    expect(events).not.toHaveBeenCalled();
  });

  it('lets go of several with a press beside them, and of one alone never', async () => {
    const { props } = await openTree({ multiple: true, selection: ['app.ts', 'docs'] });
    await click(tree());
    expect(chosen()).toEqual([]);
    Object.assign(props, { multiple: false, selection: ['docs'] });
    await nextTick();
    await click(tree());
    expect(chosen()).toEqual(['docs']);
  });

  it('says what is open, whatever is chosen', async () => {
    await openTree({ nodes: [node('app.ts', undefined, { isCurrent: true }), node('index.ts')], multiple: true });
    await click(row('index.ts'), { metaKey: true });
    const current = rows().filter((element) => element.hasAttribute('aria-current'));
    expect([current.map(nameOf), chosen()]).toEqual([['app.ts'], ['index.ts']]);
  });

  it('leaves a button in a row to itself', async () => {
    const pressed = vi.fn();
    const { events } = await openTree({}, {
      after: ({ node: { id } }: { node: TreeNode<string> }) => h('button', { 'aria-label': `Stage ${id}`, 'onClick': pressed }),
    } as never);
    byRole('button', 'Stage readme.md').click();
    await nextTick();
    expect(pressed).toHaveBeenCalledOnce();
    expect(events).not.toHaveBeenCalled();
    expect(chosen()).toEqual([]);
  });

  it('asks for a menu about what is chosen, which what was clicked becomes', async () => {
    const menu = vi.fn((clicked: TreeNode<string> | undefined, all: TreeNode<string>[]) => [
      { label: clicked ? `Copy ${all.map(({ id }) => id).join(', ')}` : 'New file' },
    ]);
    await openTree({ menu, multiple: true, selection: ['readme.md', 'src', 'app.ts'] });
    const openMenu = async (element: Element) => {
      element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await settle();
    };
    await openMenu(row('app.ts'));
    expect(byRole('menuitem', 'Copy src, app.ts, readme.md')).toBeTruthy();
    await press('Escape');
    await settle();
    await openMenu(row('docs'));
    expect(chosen()).toEqual(['docs']);
    expect(byRole('menuitem', 'Copy docs')).toBeTruthy();
    await press('Escape');
    await settle();
    await openMenu(tree());
    expect(byRole('menuitem', 'New file')).toBeTruthy();
    expect(chosen()).toEqual(['docs']);
    for (const [clicked, all] of menu.mock.calls) {
      expect(clicked ? all.includes(clicked) : all.length === 0, 'the one that was clicked is among them').toBe(true);
    }
  });
});

describe('children that come later', () => {
  it('are asked for when their branch is opened, and only then', async () => {
    const { events, props } = await openTree({ nodes: [node('big', undefined, { isBranch: true })], expanded: [] });
    await press('ArrowRight');
    expect(events.mock.calls).toEqual([['load', 'big']]);
    expect(byRole('status', 'Loading')).toBeTruthy();

    props.nodes = [node('big', [], { isBranch: true })];
    await nextTick();
    expect(document.querySelector('[role="status"][aria-label="Loading"]')).toBeNull();
    expect(tree().textContent).toContain('Empty');
    await press('ArrowLeft');
    await press('ArrowRight');
    expect(events).toHaveBeenCalledOnce();

    props.nodes = [node('big', undefined, { isBranch: true, problem: 'No permission' })];
    await nextTick();
    expect(tree().textContent).toContain('No permission');
  });
});

describe('a name edited in place', () => {
  const field = () => document.querySelector<HTMLInputElement>('[role="treeitem"] input')!;
  const write = (text: string) => {
    field().value = text;
    field().dispatchEvent(new Event('input', { bubbles: true }));
    return nextTick();
  };

  it.each([
    { of: 'a file but for its extension', fileNames: true, chosenPart: 'readme' },
    { of: 'anything else', fileNames: false, chosenPart: 'readme.md' },
    { of: 'one of the files among other things', fileNames: ({ id }: TreeNode<string>) => id === 'readme.md', chosenPart: 'readme' },
    { of: 'one of the other things among files', fileNames: ({ id }: TreeNode<string>) => id !== 'readme.md', chosenPart: 'readme.md' },
  ])('starts with the name of $of chosen, and is kept with Enter', async ({ fileNames, chosenPart }) => {
    const { events } = await openTree({ renamable: true, fileNames });
    await press('End');
    await press('F2');
    expect(document.activeElement).toBe(field());
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, chosenPart.length]);
    await write('notes.md');
    await press('Enter');
    expect(events.mock.calls).toEqual([
      ['rename', 'readme.md', 'notes.md'],
      ['rename-end', 'readme.md'],
    ]);
    expect(document.activeElement).toBe(tree());
  });

  it('is only of what can have another name, where some can’t', async () => {
    const { events } = await openTree({ renamable: ({ id }: TreeNode<string>) => id !== 'src', enterRenames: true });
    await press('Home');
    await press('F2');
    expect(field()).toBeNull();
    await press('Enter');
    expect(events, 'Enter opens it, as it does where no name can be edited').toHaveBeenCalledWith('open', 'src');
    await press('End');
    await press('F2');
    expect(field().value).toBe('readme.md');
  });

  it('is given up with Escape, and is not renamed to what it is called', async () => {
    const { events } = await openTree({ renamable: true, enterRenames: true });
    await press('End');
    await press('Enter');
    await write('other');
    await press('Escape');
    await press('Enter');
    await press('Enter');
    expect(events.mock.calls).toEqual([
      ['rename-end', 'readme.md'],
      ['rename-end', 'readme.md'],
    ]);
  });

  it('stays until the name is one it can have, and is kept when the focus goes elsewhere', async () => {
    const validateName = (_node: TreeNode<string>, name: string) => (name === 'docs' ? 'docs is taken' : undefined);
    const { events } = await openTree({ renamable: true, validateName });
    await press('End');
    await press('F2');
    await write('docs');
    await press('Enter');
    expect(events).not.toHaveBeenCalled();
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(field().getAttribute('aria-description')).toBe('docs is taken');
    expect(document.querySelector('[role="tooltip"]')?.textContent, 'under the field').toBe('docs is taken');
    expect(said()).toBe('docs is taken');
    await write('guide');
    expect(field().getAttribute('aria-invalid')).toBeNull();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    field().blur();
    await nextTick();
    expect(events.mock.calls[0]).toEqual(['rename', 'readme.md', 'guide']);
    expect(field()).toBeNull();
  });
});

describe('moving what is in it', () => {
  const HEIGHT = 20;
  /** jsdom lays nothing out: the rows are given places under each other */
  function lay() {
    rows().forEach((element, index) => {
      element.getBoundingClientRect = () => new DOMRect(0, index * HEIGHT, 100, HEIGHT);
    });
  }
  const transfer = (types: string[] = [], dropped: File[] = []) =>
    ({ types, files: dropped, effectAllowed: '', dropEffect: '', setDragImage: () => {} }) as unknown as DataTransfer;

  function drag(type: string, element: Element, dataTransfer: DataTransfer, part = 0.5) {
    const at = rows().indexOf(element as HTMLElement);
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: (at + part) * HEIGHT });
    element.dispatchEvent(Object.assign(event, { dataTransfer }));
    return nextTick();
  }
  const moves = (events: ReturnType<typeof vi.fn>) =>
    events.mock.calls
      .filter(([name]) => name === 'move')
      .map(([, move]) => {
        const { nodes, target, position } = move as TreeMove<string>;
        return `${nodes.map(({ id }) => id).join('+')} ${position} ${target?.id}`;
      });

  async function dragTo(from: string, to: string | undefined, part?: number) {
    lay();
    const data = transfer();
    await drag('dragstart', row(from), data);
    const over = to === undefined ? tree() : row(to);
    await drag('dragover', over, data, part);
    const { dropEffect } = data;
    await drag('drop', over, data, part);
    await drag('dragend', row(from), data);
    return dropEffect;
  }

  it('puts something under a branch, or beside what isn’t one, where the order is not the user’s', async () => {
    const { events } = await openTree({ movable: true });
    expect(await dragTo('readme.md', 'docs')).toBe('move');
    expect(await dragTo('readme.md', 'app.ts')).toBe('move');
    expect(await dragTo('app.ts', undefined)).toBe('move');
    expect(moves(events)).toEqual(['readme.md inside docs', 'readme.md inside src', 'app.ts inside undefined']);
  });

  it('puts something under what shows no children, where anything can have some', async () => {
    const { events } = await openTree({ movable: true, nests: true });
    expect(await dragTo('readme.md', 'app.ts', 0.1)).toBe('move');
    vi.useFakeTimers();
    await drag('dragstart', row('readme.md'), transfer());
    await drag('dragover', row('app.ts'), transfer());
    vi.advanceTimersByTime(1000);
    await nextTick();
    expect(moves(events)).toEqual(['readme.md inside app.ts']);
    expect(events, 'what it holds is not known here, and holding something over it asks for nothing').not.toHaveBeenCalledWith(
      'load',
      expect.anything(),
    );
  });

  it('refuses to put something where it is, in itself, or where it may not go', async () => {
    const canMove = vi.fn(
      (_nodes: readonly TreeNode<string>[], { target }: { target: TreeNode<string> | undefined }) => target?.id !== 'docs',
    );
    const { events } = await openTree({ movable: true, canMove });
    expect(await dragTo('app.ts', 'index.ts')).toBe('none');
    expect(await dragTo('src', 'app.ts')).toBe('none');
    expect(await dragTo('readme.md', undefined)).toBe('none');
    expect(await dragTo('readme.md', 'docs')).toBe('none');
    expect(moves(events)).toEqual([]);
  });

  it('puts something between two others where the order is the user’s', async () => {
    const { events } = await openTree({ movable: true, ordered: true });
    await dragTo('readme.md', 'docs', 0.1);
    await dragTo('readme.md', 'docs', 0.5);
    await dragTo('app.ts', 'docs', 0.9);
    // Under an open branch is before the first of its children
    await dragTo('readme.md', 'src', 0.9);
    expect(moves(events)).toEqual(['readme.md before docs', 'readme.md inside docs', 'app.ts after docs', 'readme.md before app.ts']);
  });

  it('takes along all that is chosen', async () => {
    const { events } = await openTree({ movable: true, multiple: true, selection: ['app.ts', 'readme.md'] });
    await dragTo('readme.md', 'docs');
    await dragTo('index.ts', 'docs');
    expect(moves(events)).toEqual(['app.ts+readme.md inside docs', 'index.ts inside docs']);
  });

  it('opens a closed branch something is held over', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { props } = await openTree({ movable: true, expanded: [] });
    lay();
    const data = transfer();
    await drag('dragstart', row('readme.md'), data);
    await drag('dragover', row('src'), data);
    vi.advanceTimersByTime(500);
    expect(props.expanded).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(props.expanded).toEqual(['src']);
  });

  it('takes files from outside only when it is to', async () => {
    const dropped = [new File(['x'], 'photo.png')];
    const { events, props } = await openTree({ takesFiles: false });
    lay();
    await drag('dragover', row('app.ts'), transfer(['Files'], dropped));
    await drag('drop', row('app.ts'), transfer(['Files'], dropped));
    expect(events).not.toHaveBeenCalled();
    props.takesFiles = true;
    await nextTick();
    await drag('dragover', row('app.ts'), transfer(['Files'], dropped));
    await drag('drop', row('app.ts'), transfer(['Files'], dropped));
    expect(events.mock.calls).toEqual([['drop-files', dropped, { target: expect.objectContaining({ id: 'src' }), position: 'inside' }]]);
  });

  it('takes them between two others too where the order is the user’s, and only at the places it says', async () => {
    const takesFiles = ({ target, position }: TreePlace<string>) => !(target?.id === 'docs' && position === 'inside');
    const { events } = await openTree({ ordered: true, takesFiles });
    lay();
    const dropAt = async (name: string, part: number) => {
      const data = transfer(['Files']);
      await drag('dragover', row(name), data, part);
      await drag('drop', row(name), data, part);
      return data.dropEffect;
    };
    expect([await dropAt('docs', 0.1), await dropAt('docs', 0.6), await dropAt('app.ts', 0.5)]).toEqual(['copy', 'copy', 'copy']);
    const places = events.mock.calls.map(([, , place]) => {
      const { target, position } = place as TreePlace<string>;
      return `${position} ${target?.id}`;
    });
    expect(places, 'where it may not go into something, it goes beside it').toEqual(['before docs', 'after docs', 'inside app.ts']);
  });

  it('moves with Alt and the arrows in an ordered tree, and says where it is then', async () => {
    const { events, props } = await openTree({ movable: true, ordered: true });
    await press('End');
    await press('ArrowUp', { altKey: true });
    expect(moves(events)).toEqual(['readme.md before docs']);
    // Whoever holds the nodes moves it, and where it went is said once it is there
    const [src, docs, readme] = props.nodes;
    props.nodes = [src, readme, docs];
    await nextTick();
    expect(said()).toBe('readme.md, 2 of 3');
    expect(active()).toBe('readme.md');

    await press('ArrowRight', { altKey: true });
    props.nodes = [{ ...src, children: [...src.children!, readme] }, docs];
    await nextTick();
    expect(said()).toBe('readme.md, 3 of 3 in src');

    await press('Home');
    await press('ArrowUp', { altKey: true });
    expect(moves(events)).toEqual(['readme.md before docs', 'readme.md inside src']);
    expect(said()).toBe('src, 1 of 2');
  });

  it('leaves Alt and the arrows alone where the order is not the user’s', async () => {
    const { events } = await openTree({ movable: true });
    await press('End');
    expect(await press('ArrowUp', { altKey: true })).toBe(true);
    expect(events).not.toHaveBeenCalled();
  });
});

describe('drawing it again', () => {
  it('draws only the two rows a key goes between, however many there are', async () => {
    const drawn = vi.fn();
    const nodes = Array.from({ length: 200 }, (_, index) => node(`${index}`));
    await mount(Tree, { label: 'Rows', nodes }, { after: ({ node: { id } }: { node: TreeNode }) => void drawn(id) });
    expect(drawn).toHaveBeenCalledTimes(200);
    tree().focus();
    await nextTick();
    drawn.mockClear();
    await press('ArrowDown');
    expect(drawn.mock.calls.flat()).toEqual(['0', '1']);
  });

  it('draws only what is another, where the rest of the nodes are the ones it had', async () => {
    const drawn = vi.fn();
    const files = Array.from({ length: 50 }, (_, index) => node(`${index}`));
    // `_` says of slots what it says of a template's: they are the same functions each time
    const slots = { after: ({ node: { id } }: { node: TreeNode }) => [drawn(id)], _: 1 };
    const { props } = await openTree({ nodes: [node('src', files)] }, slots as never);
    drawn.mockClear();
    props.nodes = [node('src', files.with(3, node('3', undefined, { isCurrent: true })))];
    await nextTick();
    expect(drawn.mock.calls.flat()).toEqual(['src', '3']);
  });

  it('draws what its owner puts in a row now, whatever it was when the row was drawn', async () => {
    const nodes = [node('a.md')];
    const Owner = ({ size }: { size: string }) => h(Tree, { label: 'Files', nodes }, { after: () => size });
    const { props } = await mountHeld(Owner, { size: '1 KB' }, []);
    expect(names()).toEqual(['a.md1 KB']);
    props.size = '2 KB';
    await nextTick();
    expect(names()).toEqual(['a.md2 KB']);
  });

  /** A tree that something of everything can be told of */
  const given: Partial<Props> = {
    nodes: [node('src', [node('app.ts')]), node('docs', []), node('dist', undefined, { isBranch: true, problem: 'Gone' }), node('a.md')],
    expanded: ['src', 'docs', 'dist'],
    selection: ['a.md'],
    renaming: null,
    query: 'a',
    movable: false,
    rowHeight: 26,
    indent: 14,
    emptyText: 'Empty',
  };
  /** The tree as it is drawn with these, once what is to change has changed */
  async function look(props: Partial<Props>, change: Partial<Props> = {}) {
    const held = await mountHeld(Tree, { label: 'Files', ...props });
    Object.assign(held.props, change);
    await settle();
    const drawn = tree().cloneNode(true) as Element;
    // They are only there for one part of the page to name another, and count up
    for (const element of drawn.querySelectorAll('[id]')) element.id = '';
    unmountAll();
    return drawn;
  }

  it.each<Partial<Props>>([
    { selection: ['app.ts', 'docs'] },
    { renaming: 'app.ts' },
    { query: 'app' },
    { movable: true },
    { rowHeight: 40 },
    { indent: 30 },
    { emptyText: 'Nothing here' },
    { expanded: ['src'] },
    { nodes: [node('b.md'), node('a.md')] },
    { nodes: [node('src', [node('app.ts', undefined, { isCurrent: true })]), node('docs', [], { name: 'guides' }), node('a.md')] },
  ])('looks as one that was drawn so from the start: %j', async (change) => {
    const changed = await look(given, change);
    expect(changed).toEqual(await look({ ...given, ...change }));
    expect(changed).not.toEqual(await look(given));
  });
});
