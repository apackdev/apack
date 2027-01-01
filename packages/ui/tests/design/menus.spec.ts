// @vitest-environment jsdom
// What opens over the page: menus from a button and from a right click, popovers and dialogs
import { isAnyMenuOpen } from '@apackdev/sdk/fe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, ref } from 'vue';
import { byRole, mount, mountHeld, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import Button from '../../src/design/Button.vue';
import ContextMenu from '../../src/design/ContextMenu.vue';
import Dialog from '../../src/design/Dialog.vue';
import Menu from '../../src/design/Menu.vue';
import Popover from '../../src/design/Popover.vue';

afterEach(unmountAll);

const focused = () => document.activeElement;
const items = () => [...document.querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent!.trim());

describe('a menu', () => {
  async function openMenu(given: Record<string, unknown>, slots: Record<string, () => unknown> = {}) {
    await mount(Menu, given, { default: () => h('button', { type: 'button' }, 'More'), ...slots });
    const button = byRole('button', 'More');
    button.focus();
    await press('Enter');
    await settle();
    return button;
  }

  it('opens from its button, and says that a menu is open until it is closed', async () => {
    const button = await openMenu({ items: [{ label: 'Rename' }] });
    expect(items()).toEqual(['Rename']);
    expect(focused()).toBe(byRole('menuitem', 'Rename'));
    expect(isAnyMenuOpen.value).toBe(true);

    await press('Escape');
    await settle();
    expect(items()).toEqual([]);
    expect(focused()).toBe(button);
    expect(isAnyMenuOpen.value).toBe(false);
  });

  it('runs what was chosen once the focus is back, so that it can go where the action takes it', async () => {
    const focusedWhenRun: (Element | null)[] = [];
    const run = vi.fn(() => void focusedWhenRun.push(focused()));
    const other = vi.fn();
    const button = await openMenu({
      items: [
        { heading: 'Note' },
        { label: 'Open', run: other },
        { separator: true },
        { label: 'Move', disabled: true },
        { label: 'Rename', run },
      ],
    });
    await press('ArrowDown');
    expect(focused()).toBe(byRole('menuitem', 'Rename'));
    await press('Enter');
    await settle();
    expect(run).toHaveBeenCalledOnce();
    expect(focusedWhenRun).toEqual([button]);
    expect(other).not.toHaveBeenCalled();
  });

  it('says what is on, and what is off', async () => {
    await openMenu({ items: [{ label: 'Wrap lines', checked: true }, { label: 'Line numbers', checked: false }, { label: 'Copy' }] });
    const checks = [...document.querySelectorAll('[role="menuitemcheckbox"]')].map((item) => [
      item.textContent!.trim(),
      item.getAttribute('aria-checked'),
    ]);
    expect(checks).toEqual([
      ['Wrap lines', 'true'],
      ['Line numbers', 'false'],
    ]);
    expect(byRole('menuitem', 'Copy').hasAttribute('aria-checked')).toBe(false);
  });

  it('says below a row what its name does not, which is read after the name', async () => {
    const saved = { label: 'Save a copy', description: 'Your changes stay in this file too.' };
    await openMenu({
      items: [saved, { label: 'Open with', description: 'Another app', items: [{ label: 'Preview' }] }, { label: 'Close' }],
    });
    const readAfter = (name: string) => {
      const id = byRole('menuitem', name).getAttribute('aria-describedby');
      return id && document.getElementById(id)!.textContent;
    };
    expect(['Save a copy', 'Open with', 'Close'].map(readAfter)).toEqual(['Your changes stay in this file too.', 'Another app', null]);
  });

  it('stays open for what is turned on and off one after another, and runs it at once', async () => {
    const run = vi.fn();
    const done = vi.fn();
    await openMenu({
      items: [
        { label: 'Tests', checked: true, staysOpen: true, run },
        { label: 'Done', run: done },
      ],
    });
    byRole('menuitemcheckbox', 'Tests').focus();
    await press('Enter');
    expect(run).toHaveBeenCalledOnce();
    await settle();
    byRole('menuitemcheckbox', 'Tests').click();
    await settle();
    expect(run).toHaveBeenCalledTimes(2);

    byRole('menuitem', 'Done').click();
    await settle();
    expect(done).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('opens a menu of its own beside the row, and runs what is chosen there', async () => {
    const run = vi.fn();
    const button = await openMenu({ items: [{ label: 'Open with', items: [{ label: 'Preview' }, { label: 'Editor', run }] }] });
    await press('ArrowRight');
    await settle();
    expect(focused()).toBe(byRole('menuitem', 'Preview'));
    await press('ArrowLeft');
    await settle();
    expect(items()).toEqual(['Open with']);

    await press('ArrowRight');
    await settle();
    await press('ArrowDown');
    await press('Enter');
    await settle();
    expect(run).toHaveBeenCalledOnce();
    expect(items()).toEqual([]);
    expect(focused()).toBe(button);
  });

  it('stays at the row that the keys went to where others come and go, also such as are called the same', async () => {
    const ran: string[] = [];
    const row = (id: string, label = id) => ({ label, run: () => ran.push(id) });
    const rows = [row('Ask'), { separator: true as const }, row('Auto'), row('Everything')];
    const all = [{ heading: 'From the next turn on' }, { separator: true as const }, row('first', 'Same'), ...rows, row('last', 'Same')];
    const nameOf = (item: (typeof all)[number]) => ('label' in item ? item.label : 'heading' in item ? item.heading : 'separator');
    const shown = () =>
      [...document.querySelector('[role="menu"]')!.children].map((one) => one.textContent!.trim() || one.getAttribute('role'));
    const more = () => h('button', { type: 'button' }, 'More');
    const { props } = await mountHeld(Menu, { items: all }, [], { default: more });
    byRole('button', 'More').focus();
    await press('Enter');
    await settle();
    byRole('menuitem', 'Auto').focus();
    for (const items of [rows, all, [...rows, row('last', 'Same')], rows]) {
      props.items = items;
      await settle();
      expect(shown()).toEqual(items.map(nameOf));
      expect(focused()).toBe(byRole('menuitem', 'Auto'));
    }
    await press('Enter');
    await settle();
    expect(ran).toEqual(['Auto']);
  });

  it('asks what it offers each time it opens', async () => {
    let name = 'One';
    const offered = vi.fn(() => [{ label: name }]);
    await openMenu({ items: offered });
    expect(items()).toEqual(['One']);
    await press('Escape');
    await settle();
    name = 'Two';
    await press('Enter');
    await settle();
    expect(items()).toEqual(['Two']);
  });

  it('is open for as long as whoever holds that says so', async () => {
    const { props, changes } = await mountHeld(Menu, { open: false, items: [{ label: 'Rename' }] }, ['open'], {
      default: () => h('button', { type: 'button' }, 'More'),
    });
    props.open = true;
    await settle();
    expect(items()).toEqual(['Rename']);
    await press('Escape');
    expect(changes).toEqual([['open', false]]);
  });

  it('holds a field among its rows, which types what it is given and is left with the arrows', async () => {
    await openMenu(
      { items: [{ label: 'Pin' }, { slot: 'name' }, { label: 'Close' }] },
      { name: () => h('input', { 'aria-label': 'Group name' }) },
    );
    await press('ArrowDown');
    const field = byRole('textbox', 'Group name');
    expect(focused()).toBe(field);
    // A letter would look for a row that starts with it, and the space bar would press one
    expect(await press('c')).toBe(true);
    expect(await press(' ')).toBe(true);
    await settle();
    expect(focused()).toBe(field);
    await press('ArrowDown');
    expect(focused()).toBe(byRole('menuitem', 'Close'));
    await press('ArrowUp');
    expect(focused()).toBe(field);
    await press('ArrowUp');
    expect(focused()).toBe(byRole('menuitem', 'Pin'));
  });
});

describe('a context menu', () => {
  function rightClick(element: Element): boolean {
    return element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  }
  const list = (extra: () => unknown = () => []) =>
    h('ul', { 'aria-label': 'Files' }, [
      h('li', { id: 'a', tabindex: 0 }, 'a.txt'),
      h('li', { id: 'b', tabindex: 0 }, 'b.txt'),
      extra() as never,
    ]);

  it('offers what is for the element that was clicked, and for the next one that is', async () => {
    const opened = vi.fn();
    const closed = vi.fn();
    const ran: string[] = [];
    const offer = (clicked: Element) =>
      clicked.id ? [{ label: `Delete ${clicked.id}`, danger: true, run: () => ran.push(clicked.id) }] : [];
    await mount(ContextMenu, { items: offer, label: 'File', onOpen: opened, onClose: closed }, { default: () => list() });
    const [a, b] = ['a', 'b'].map((id) => document.getElementById(id)!);
    a.focus();
    expect(document.querySelector('[data-context-menu]')?.getAttribute('aria-label'), 'how it is found').toBe('Files');

    expect(rightClick(a)).toBe(false);
    await settle();
    expect(items()).toEqual(['Delete a']);
    expect(document.querySelector('[role="menu"]')!.getAttribute('aria-label')).toBe('File');
    expect(rightClick(b)).toBe(false);
    await settle();
    expect(items()).toEqual(['Delete b']);
    expect(opened.mock.calls.map(([element]) => element.id)).toEqual(['a', 'b']);

    await press('ArrowDown');
    await press('Enter');
    await settle();
    expect(ran).toEqual(['b']);
    expect(closed).toHaveBeenCalled();
    expect(focused()).toBe(a);
    expect(isAnyMenuOpen.value).toBe(false);
  });

  it('has nothing open beside its rows for the next one, also where those are called the same', async () => {
    const offer = ({ id }: Element) => [{ label: 'Rename' }, { label: 'Move to', items: [{ label: `Away from ${id}` }] }];
    await mount(ContextMenu, { items: offer }, { default: () => list() });
    for (const id of ['a', 'b']) {
      rightClick(document.getElementById(id)!);
      await settle();
      expect(items()).toEqual(['Rename', 'Move to']);
      byRole('menuitem', 'Move to').focus();
      await press('Enter');
      await settle();
      expect(items()).toEqual(['Rename', 'Move to', `Away from ${id}`]);
    }
  });

  it('stays about what was clicked while others come before it, where what is offered is found by its place', async () => {
    const files = ref(['a', 'b']);
    const ran: string[] = [];
    const offer = (clicked: Element) => {
      const file = files.value[[...clicked.parentElement!.children].indexOf(clicked)];
      return [{ label: `Delete ${file}`, run: () => ran.push(file) }];
    };
    const drawn = () =>
      h(
        'ul',
        files.value.map((file) => h('li', { key: file, id: file }, file)),
      );
    await mount(ContextMenu, { items: offer }, { default: drawn });
    rightClick(document.getElementById('b')!);
    await settle();
    files.value = ['new', 'a', 'b'];
    await settle();
    expect(document.querySelectorAll('li')).toHaveLength(3);
    expect(items()).toEqual(['Delete b']);
    byRole('menuitem', 'Delete b').click();
    await settle();
    expect(ran).toEqual(['b']);
  });

  it('shows what changes in the list it is given while it is open', async () => {
    const { props } = await mountHeld(ContextMenu, { items: [{ label: 'Bold', checked: false, staysOpen: true }] }, [], {
      default: () => list(),
    });
    rightClick(document.getElementById('a')!);
    await settle();
    props.items = [{ label: 'Bold', checked: true, staysOpen: true }];
    await settle();
    expect(byRole('menuitemcheckbox', 'Bold').getAttribute('aria-checked')).toBe('true');
  });

  it('is not found, and leaves the click to the system, while it is turned off', async () => {
    await mount(ContextMenu, { items: [{ label: 'Delete' }], disabled: true }, { default: () => list() });
    expect(document.querySelector('[data-context-menu]')).toBeNull();
    expect(rightClick(document.getElementById('a')!)).toBe(true);
    await settle();
    expect(items()).toEqual([]);
  });

  it('leaves the click to the system where it has nothing to offer, and over text being edited', async () => {
    await mount(
      ContextMenu,
      { items: (clicked: Element) => (clicked.tagName === 'UL' ? [] : [{ label: 'Delete' }]) },
      { default: () => list(() => h('input', { id: 'text' })) },
    );
    expect(rightClick(document.querySelector('ul')!)).toBe(true);
    expect(rightClick(document.getElementById('text')!)).toBe(true);
    await settle();
    expect(items()).toEqual([]);
  });

  it('is opened from the field that takes the keys of a terminal, which nobody sees', async () => {
    const terminal = () => h('textarea', { id: 'keys', style: { opacity: 0 } });
    await mount(ContextMenu, { items: [{ label: 'Clear' }] }, { default: () => list(terminal) });
    expect(rightClick(document.getElementById('keys')!)).toBe(false);
    await settle();
    expect(items()).toEqual(['Clear']);
  });

  it('is opened by a right click on the box of a row that can be checked', async () => {
    const box = () => h('input', { id: 'done', type: 'checkbox' });
    await mount(ContextMenu, { items: [{ label: 'Delete' }] }, { default: () => list(box) });
    expect(rightClick(document.getElementById('done')!)).toBe(false);
    await settle();
    expect(items()).toEqual(['Delete']);
  });

  it('is opened under an element, and closed again, by code', async () => {
    let menu!: InstanceType<typeof ContextMenu>;
    const closed = vi.fn();
    await mount(
      ContextMenu,
      { ref: (it: typeof menu) => (menu = it ?? menu), items: ({ id }: Element) => [{ label: `Rename ${id}` }], onClose: closed },
      { default: () => list() },
    );
    const a = document.getElementById('a')!;
    a.focus();
    menu.openOn(a);
    await settle();
    expect(items()).toEqual(['Rename a']);
    expect(closed).not.toHaveBeenCalled();

    menu.close();
    await settle();
    expect(items()).toEqual([]);
    expect(closed).toHaveBeenCalledOnce();
    expect(focused()).toBe(a);
    expect(isAnyMenuOpen.value).toBe(false);
  });

  it('answers once where one is inside another', async () => {
    await mount(
      ContextMenu,
      { items: [{ label: 'Outer' }] },
      { default: () => h('div', [h(ContextMenu, { items: [{ label: 'Inner' }] }, () => h('p', { id: 'inner' }, 'Text'))]) },
    );
    rightClick(document.getElementById('inner')!);
    await settle();
    expect(items()).toEqual(['Inner']);
  });

  it('is around a button that opens a menu of its own, by a press and by a key', async () => {
    const onButton = () => h(ContextMenu, { items: [{ label: 'Start with this' }] }, () => h('button', { type: 'button' }, 'Mode'));
    await mount(Menu, { items: [{ label: 'Plan' }, { label: 'Build' }] }, { default: onButton });
    const button = byRole('button', 'Mode');
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    const ways: [string, () => unknown, string[]][] = [
      ['a press', () => button.click(), ['Plan', 'Build']],
      ['Enter', () => press('Enter'), ['Plan', 'Build']],
      ['a right click', () => rightClick(button), ['Start with this']],
    ];
    for (const [way, open, offered] of ways) {
      button.focus();
      await open();
      await settle();
      expect(items(), way).toEqual(offered);
      expect(button.getAttribute('aria-expanded'), way).toBe(String(offered.length === 2));
      await press('Escape');
      await settle();
      expect(items(), way).toEqual([]);
      expect(focused(), way).toBe(button);
    }
  });
});

describe('a popover', () => {
  const field = () => h('input', { 'aria-label': 'Name' });

  it('takes the focus to its first field, and gives it back', async () => {
    let close = () => {};
    await mount(
      Popover,
      { label: 'Filters' },
      {
        trigger: () => h('button', { type: 'button' }, 'Filter'),
        default: (scope: { close: () => void }) => {
          close = scope.close;
          return [h('button', { type: 'button' }, 'Clear'), field()];
        },
      },
    );
    const trigger = byRole('button', 'Filter');
    trigger.focus();
    trigger.click();
    await settle();
    expect(focused()).toBe(byRole('textbox', 'Name'));
    expect(isAnyMenuOpen.value).toBe(true);

    await press('Escape');
    await settle();
    expect(focused()).toBe(trigger);
    expect(isAnyMenuOpen.value).toBe(false);

    trigger.click();
    await settle();
    close();
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('does what was chosen in it once the focus is back, so that it can go where that takes it', async () => {
    const focusedThen = vi.fn(focused);
    await mount(
      Popover,
      { label: 'Recent' },
      {
        trigger: () => h('button', { type: 'button' }, 'Recent'),
        default: ({ close }: { close: (then?: () => void) => void }) =>
          h('button', { type: 'button', onClick: () => close(focusedThen) }, 'Groceries'),
      },
    );
    const trigger = byRole('button', 'Recent');
    trigger.focus();
    trigger.click();
    await settle();
    byRole('button', 'Groceries').click();
    await settle();
    expect(focusedThen).toHaveBeenCalledOnce();
    expect(focusedThen).toHaveReturnedWith(trigger);

    trigger.click();
    await settle();
    await press('Escape');
    await settle();
    expect(focusedThen).toHaveBeenCalledOnce();
  });

  it('gives the focus back to what had it, when a key opened it from there and not its button', async () => {
    const text = document.body.appendChild(document.createElement('textarea'));
    const beside = document.body.appendChild(document.createElement('input'));
    text.focus();
    const trigger = () => h('button', { type: 'button' }, 'Recent');
    const held = await mountHeld(Popover, { label: 'Recent', open: false }, ['open'], { trigger, default: field });
    held.props.open = true;
    await settle();
    expect(focused()).toBe(byRole('textbox', 'Name'));
    await press('Escape');
    await settle();
    expect(focused()).toBe(text);

    held.props.open = true;
    await settle();
    beside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    beside.focus();
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(focused()).toBe(beside);
  });

  it('stands at the place it is given with what opens it, and leaves its button as it was', async () => {
    const trigger = () => h('button', { type: 'button' }, 'Prompts');
    const held = await mountHeld(Popover, { label: 'Prompts', open: false, anchor: undefined }, ['open'], { trigger, default: field });
    const button = byRole('button', 'Prompts');
    button.focus();
    Object.assign(held.props, { open: true, anchor: { getBoundingClientRect: () => new DOMRect(120, 80, 0, 0) } });
    await settle();
    const { transform } = document.querySelector<HTMLElement>('[data-reka-popper-content-wrapper]')!.style;
    const [x, y] = transform.match(/-?\d+/g)!.map(Number);
    // Over it or under it
    expect([x, Math.abs(y! - 80)]).toEqual([120, 6]);

    await press('Escape');
    held.props.anchor = undefined;
    await settle();
    expect(byRole('button', 'Prompts')).toBe(button);
    expect(focused()).toBe(button);
  });

  it('is named by itself where nothing on the page opened it', async () => {
    await mount(Popover, { label: 'Link', open: true, anchor: { getBoundingClientRect: () => new DOMRect() } }, { default: field });
    await settle();
    expect(document.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe('Link');
  });
});

describe('a dialog', () => {
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]')!;
  const textOf = (attribute: string) => document.getElementById(dialog().getAttribute(attribute)!)?.textContent?.trim();

  async function openDialog(given: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
    const list = document.body.appendChild(document.createElement('ul'));
    list.tabIndex = 0;
    const opener = list.appendChild(document.createElement('li')).appendChild(document.createElement('button'));
    opener.focus();
    const submitted = vi.fn();
    const held = await mountHeld(Dialog, { open: false, title: 'Rename note', onSubmit: submitted, ...given }, ['open'], slots);
    held.props.open = true;
    await settle();
    return { ...held, list, opener, submitted };
  }

  it('is named and described, and gives the focus back to what opened it', async () => {
    const { opener, changes } = await openDialog({ description: 'Links to it follow.' });
    expect(textOf('aria-labelledby')).toBe('Rename note');
    expect(textOf('aria-describedby')).toBe('Links to it follow.');
    expect(dialog().contains(focused())).toBe(true);
    await press('Escape');
    await settle();
    expect(changes).toEqual([['open', false]]);
    expect(focused()).toBe(opener);
  });

  it('gives the focus to the list of what opened it, once that is gone', async () => {
    const { list, opener } = await openDialog();
    opener.parentElement!.remove();
    await press('Escape');
    await settle();
    expect(focused()).toBe(list);
  });

  it('leaves the focus where whoever opened it puts it', async () => {
    const field = document.body.appendChild(document.createElement('input'));
    await openDialog({
      onCloseAutoFocus: (event: Event) => {
        event.preventDefault();
        field.focus();
      },
    });
    await press('Escape');
    await settle();
    expect(focused()).toBe(field);
  });

  it('is described by nothing when there is no description', async () => {
    await openDialog();
    expect(dialog().hasAttribute('aria-describedby')).toBe(false);
  });

  it('starts in its field, and does what it is for when the form is sent', async () => {
    const { submitted, changes } = await openDialog({ action: 'Rename' }, { default: () => h('input', { 'aria-label': 'Name' }) });
    expect(focused()).toBe(byRole('textbox', 'Name'));
    byRole('button', 'Rename').click();
    expect(submitted).toHaveBeenCalledOnce();
    // Whether it is done, and it can close, is for whoever does it to say
    expect(changes).toEqual([]);
    byRole('button', 'Cancel').click();
    expect(changes).toEqual([['open', false]]);
  });

  it('starts on its action, or on Cancel when that takes something away', async () => {
    await openDialog({ action: 'Install' });
    expect(focused()).toBe(byRole('button', 'Install'));
    unmountAll();
    await openDialog({ action: 'Delete', danger: true, role: 'alertdialog' });
    expect(dialog().getAttribute('role')).toBe('alertdialog');
    expect(focused()).toBe(byRole('button', 'Cancel'));
  });

  it('sends nothing while it is at work, or while what it holds is incomplete', async () => {
    const { props, submitted } = await openDialog({ action: 'Save', busy: true }, { default: () => h('input', { 'aria-label': 'Name' }) });
    byRole('button', 'Save').click();
    props.busy = false;
    props.actionDisabled = true;
    await nextTick();
    byRole('button', 'Save').click();
    dialog().querySelector('form')!.requestSubmit();
    expect(submitted).not.toHaveBeenCalled();
    props.actionDisabled = false;
    await nextTick();
    dialog().querySelector('form')!.requestSubmit();
    expect(submitted).toHaveBeenCalledOnce();
  });

  it('is named by a title that is only said where nothing but its body is drawn', async () => {
    const { changes, opener } = await openDialog({ bare: true }, { default: () => h('input', { 'aria-label': 'Search' }) });
    expect(textOf('aria-labelledby')).toBe('Rename note');
    expect(dialog().querySelector('button')).toBeNull();
    expect(focused()).toBe(byRole('textbox', 'Search'));
    await press('Escape');
    expect(changes).toEqual([['open', false]]);
    await settle();
    expect(focused()).toBe(opener);
  });

  it('stays where it must be answered', async () => {
    const { changes } = await openDialog({ dismissible: false }, { footer: () => h(Button, null, () => 'Restart') });
    await press('Escape');
    expect(changes).toEqual([]);
    expect(byRole('button', 'Restart')).toBeTruthy();
    expect([...dialog().querySelectorAll('button')].map((button) => button.textContent!.trim())).toEqual(['Restart']);
  });
});
