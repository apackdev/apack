// The table of the Data page: a row opens by a press or by Enter, the arrows go from row to row, a heading asks for its
// order, and an id in a cell leads to the row it names
import { byRole, mount, press, settle, unmountAll } from '@apackdev/sdk/testing/fe';
import { cellOf } from '@apackdev/host/fe';
import { formatDateTime } from '@apackdev/ui/format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import DataTable from '@/views/developer/data/DataTable.vue';

afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

const isType = (name: string) => name === 'Thread';
const row = (name: string, parent: unknown = null) => ({
  id: `Thread-${name}`,
  cells: [cellOf(`Thread-${name}`, 'id', isType), cellOf(name, 'label', isType), cellOf(parent, 'parent', isType)],
});

async function table(more: object = {}) {
  const heard: [event: string, ...what: unknown[]][] = [];
  const props = reactive<Record<string, unknown>>({
    label: 'Thread rows',
    fields: ['id', 'label', 'parent'],
    rows: [row('1'), row('2', 'Thread-1'), row('3')],
    sortable: true,
    onOpen: (at: number) => heard.push(['open', at]),
    onFollow: (id: string) => heard.push(['follow', id]),
    onSort: (sort: unknown) => {
      heard.push(['sort', sort]);
      props.sort = sort;
    },
    ...more,
  });
  const root = await mount(DataTable, props);
  return { root, props, heard, rows: () => [...root.querySelectorAll<HTMLElement>('tbody tr')] };
}

it('opens the row that is pressed, and a row whose id is in a cell when that id is', async () => {
  const { heard, rows } = await table();
  rows()[1]!
    .querySelector('td:nth-child(2)')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(heard).toEqual([['open', 1]]);
  rows()[1]!.querySelector<HTMLElement>('td:nth-child(3) button')!.click();
  expect(heard.slice(1)).toEqual([['follow', 'Thread-1']]);
});

it('opens nothing when text in it was marked', async () => {
  const { heard, rows } = await table();
  const cell = rows()[0]!.querySelector('td:nth-child(2)')!;
  window.getSelection()!.selectAllChildren(cell);
  cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(heard).toEqual([]);
  window.getSelection()!.removeAllRanges();
  cell.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(heard).toEqual([['open', 0]]);
});

describe('from the keyboard', () => {
  it('is one stop for Tab, where the arrows go from row to row and Enter opens one', async () => {
    const { heard, rows } = await table();
    const stops = () => rows().map((element) => element.tabIndex);
    expect(stops()).toEqual([0, -1, -1]);
    rows()[0]!.focus();
    for (const [key, at] of [
      ['ArrowDown', 1],
      ['End', 2],
      ['ArrowDown', 2],
      ['ArrowUp', 1],
      ['Home', 0],
      ['PageDown', 2],
    ] as const) {
      expect(await press(key), 'the page does not scroll with it').toBe(false);
      expect(rows().indexOf(document.activeElement as HTMLElement), key).toBe(at);
    }
    expect(stops(), 'Tab is back where the keys were').toEqual([-1, -1, 0]);
    await press('Enter');
    expect(heard).toEqual([['open', 2]]);
  });

  it('does nothing of it for a key meant for an id in the row, or held with another', async () => {
    const { heard, rows } = await table();
    rows()[1]!.querySelector<HTMLElement>('td:nth-child(3) button')!.focus();
    await press('Enter');
    expect(heard, 'the id leads to its own row').toEqual([['follow', 'Thread-1']]);
    rows()[0]!.focus();
    for (const held of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }]) await press('ArrowDown', held);
    expect(document.activeElement).toBe(rows()[0]);
  });

  it('shows the whole of the row and of the heading it goes to, and moves none that is pressed', async () => {
    const { root, rows } = await table();
    const shown: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
      shown.push(this);
    });
    // jsdom can't tell a press from a key
    const matches = Element.prototype.matches;
    let isPressed = false;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
      return selector === ':focus-visible' ? !isPressed : matches.call(this, selector);
    });
    rows()[0]!.focus();
    await press('ArrowDown');
    byRole('button', 'parent').focus();
    isPressed = true;
    byRole('button', 'label').focus();
    expect(shown).toEqual([rows()[1], root.querySelector('th:nth-child(3)')]);
  });

  it('reaches the first row when those the keys were on are gone', async () => {
    const { props, rows } = await table();
    rows()[2]!.focus();
    props.rows = [row('1')];
    await settle();
    expect(rows().map((element) => element.tabIndex)).toEqual([0]);
  });
});

it('orders by a heading: up, then down, then as it came', async () => {
  const { root, heard } = await table();
  const heading = () => root.querySelector('th:nth-child(2)')!;
  const orders: (string | null)[] = [];
  for (let press = 0; press < 3; press++) {
    byRole('button', 'label').click();
    await settle();
    orders.push(heading().getAttribute('aria-sort'));
  }
  expect(heard).toEqual([
    ['sort', { by: 'label' }],
    ['sort', { by: 'label', isDescending: true }],
    ['sort', undefined],
  ]);
  expect(orders).toEqual(['ascending', 'descending', 'none']);
});

it('has a menu for the row that was right clicked, and none beside the rows', async () => {
  const menu = vi.fn((at: number) => [{ label: `Delete row ${at}` }]);
  const { root, rows } = await table({ menu });
  root.querySelector('th')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  expect(document.querySelector('[role="menu"]')).toBeNull();
  rows()[2]!
    .querySelector('td')!
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  byRole('menuitem', 'Delete row 2');
});

it('says what a value is: an empty text, none, a moment, and nothing where the row has no such field', async () => {
  const at = Date.UTC(2026, 0, 2, 3, 4);
  const cells = [cellOf('', 'label', isType), cellOf(null, 'label', isType), cellOf(at, 'createdAt', isType), null];
  const { rows } = await table({ fields: ['a', 'b', 'c', 'd'], rows: [{ cells }] });
  const texts = [...rows()[0]!.querySelectorAll('td')].map((cell) => cell.textContent!.trim());
  expect(texts).toEqual(['empty', 'null', formatDateTime(at), '']);
  expect(rows()[0]!.querySelector('time')!.dateTime).toBe('2026-01-02T03:04:00.000Z');
});
